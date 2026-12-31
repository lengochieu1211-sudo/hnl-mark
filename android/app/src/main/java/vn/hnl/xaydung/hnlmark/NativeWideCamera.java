package vn.hnl.xaydung.hnlmark;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.ImageFormat;
import android.graphics.YuvImage;
import android.graphics.Rect;
import java.io.ByteArrayOutputStream;
import android.hardware.camera2.*;
import android.hardware.camera2.params.OutputConfiguration;
import android.hardware.camera2.params.SessionConfiguration;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Range;
import android.util.Size;
import android.util.SizeF;
import android.view.Surface;
import org.json.JSONObject;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.Executor;

/** Local, photo-only Camera2 fallback. No guessed IDs, no zoom-out simulation. */
final class NativeWideCamera {
    private final Activity activity;
    private final CameraManager manager;
    private final HandlerThread thread = new HandlerThread("hnl-wide-camera");
    private final Handler handler;
    private volatile String token="", state="idle", error="";
    private volatile byte[] frame, still;
    private volatile long sequence=0;
    private volatile int rotation=0;
    private volatile boolean capturing=false;
    private CameraDevice device;
    private CameraCaptureSession session;
    private ImageReader preview, photo;
    private volatile Route route;
    private int attempt=0;
    private volatile long shotGeneration=0;
    private byte[] pendingStill;
    private long jpegTimestamp=-1, verifiedTimestamp=-2;
    private boolean verified=false;
    private long lastFrame=0;
    private volatile int photoAngle=0;
    private static final class Route {
        final String id, physical; final float zoom; final double fov; final int sensor;
        Route(String id,String physical,float zoom,double fov,int sensor){this.id=id;this.physical=physical;this.zoom=zoom;this.fov=fov;this.sensor=sensor;}
    }
    NativeWideCamera(Activity a){
        activity=a;manager=(CameraManager)a.getSystemService(Context.CAMERA_SERVICE);
        thread.start();handler=new Handler(thread.getLooper());
    }
    private boolean permitted(){return activity.checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED;}
    private static boolean rear(CameraCharacteristics c){
        Integer f=c.get(CameraCharacteristics.LENS_FACING);
        int[] caps=c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES);
        if(f==null||f!=CameraCharacteristics.LENS_FACING_BACK||caps==null)return false;
        for(int cap:caps)if(cap==CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES_BACKWARD_COMPATIBLE)return true;
        return false;
    }
    private static double fov(CameraCharacteristics c){
        SizeF size=c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        float[] f=c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        if(size==null||f==null||f.length!=1||f[0]<=0)return 0;
        return Math.toDegrees(2*Math.atan(Math.max(size.getWidth(),size.getHeight())/(2*f[0])));
    }
    private static int sensor(CameraCharacteristics c){Integer n=c.get(CameraCharacteristics.SENSOR_ORIENTATION);return n==null?0:n;}
    private static boolean wideFov(double f){return Double.isFinite(f)&&f>=88&&f<180;}
    private List<Route> routes(){
        List<Route> direct=new ArrayList<>(), zooms=new ArrayList<>(), physicals=new ArrayList<>();
        if(!permitted()||manager==null)return direct;
        try{
            String[] ids=manager.getCameraIdList();
            Set<String> exposed=new HashSet<>(Arrays.asList(ids));
            for(String id:ids)try{
                CameraCharacteristics c=manager.getCameraCharacteristics(id);
                if(!rear(c))continue;
                double f=fov(c);
                if(wideFov(f))direct.add(new Route(id,null,1,f,sensor(c)));
                if(Build.VERSION.SDK_INT>=30){
                    Range<Float> z=c.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                    if(z!=null&&z.getLower()>0&&z.getLower()<.99f&&z.getUpper()>=1f)
                        zooms.add(new Route(id,null,z.getLower(),0,sensor(c)));
                }
                for(String pid:c.getPhysicalCameraIds())try{
                    if(exposed.contains(pid))continue;
                    CameraCharacteristics pc=manager.getCameraCharacteristics(pid);
                    double pf=fov(pc);
                    if(rear(pc)&&wideFov(pf))physicals.add(new Route(id,pid,1,pf,sensor(pc)));
                }catch(Exception ignored){ }
            }catch(Exception ignored){ }
        }catch(Exception ignored){ }
        direct.sort((a,b)->Double.compare(b.fov,a.fov));
        physicals.sort((a,b)->Double.compare(b.fov,a.fov));
        direct.addAll(zooms);direct.addAll(physicals);return direct;
    }
    boolean available(){return !routes().isEmpty();}
    String diagnostic(){
        try{
            JSONObject out=new JSONObject();
            out.put("permission",permitted());
            out.put("routes",routes().size());
            out.put("camera2Ids",permitted()&&manager!=null?manager.getCameraIdList().length:0);
            out.put("sdk",Build.VERSION.SDK_INT);return out.toString();
        }catch(Exception e){return "{}";}
    }
    private int angle(Route r){
        int screen=activity.getWindowManager().getDefaultDisplay().getRotation();
        int degrees=screen==Surface.ROTATION_90?90:screen==Surface.ROTATION_180?180:screen==Surface.ROTATION_270?270:0;
        return (r.sensor-degrees+360)%360;
    }
    private static Size choose(Size[] sizes,int limit,double aspect){
        if(sizes==null||sizes.length==0)throw new IllegalStateException("Không có kích thước ảnh Camera2.");
        Size best=null;double bestScore=Double.MAX_VALUE;
        for(Size s:sizes){
            int longEdge=Math.max(s.getWidth(),s.getHeight()),shortEdge=Math.min(s.getWidth(),s.getHeight());
            if(shortEdge<=0)continue;
            double score=Math.abs((double)longEdge/shortEdge-aspect)*350+Math.abs(longEdge-limit)+(longEdge>limit?2500:0);
            if(score<bestScore){best=s;bestScore=score;}
        }
        if(best==null)throw new IllegalStateException("Không có kích thước phù hợp.");return best;
    }
    synchronized String start(int maxEdge){
        if(!permitted()||manager==null)return "";
        String t=UUID.randomUUID().toString();token=t;state="opening";error="";frame=null;still=null;capturing=false;
        int edge=Math.max(640,Math.min(3840,maxEdge));
        handler.post(()->{closeHardware();if(!t.equals(token))return;openNext(t,routes(),0,edge);});
        return t;
    }
    private boolean current(String t){return t.equals(token);}
    private void openNext(String t,List<Route> choices,int index,int edge){
        if(!current(t))return;
        if(index>=choices.size()){fail(t,"Android không cho mở camera góc rộng.");return;}
        closeHardware();final int generation=++attempt;frame=null;state="opening";route=choices.get(index);final Route r=route;verified=false;lastFrame=0;
        try{
            CameraCharacteristics c=manager.getCameraCharacteristics(r.physical==null?r.id:r.physical);
            StreamConfigurationMap map=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            if(map==null)throw new IllegalStateException("Không có cấu hình Camera2.");
            Size stillSize=choose(map.getOutputSizes(ImageFormat.JPEG),edge,4.0/3);
            Size p=choose(map.getOutputSizes(ImageFormat.YUV_420_888),640,(double)Math.max(stillSize.getWidth(),stillSize.getHeight())/Math.min(stillSize.getWidth(),stillSize.getHeight()));
            preview=ImageReader.newInstance(p.getWidth(),p.getHeight(),ImageFormat.YUV_420_888,3);
            photo=ImageReader.newInstance(stillSize.getWidth(),stillSize.getHeight(),ImageFormat.JPEG,2);
            preview.setOnImageAvailableListener(reader->{
                try(Image img=reader.acquireLatestImage()){
                    if(img==null||!current(t)||attempt!=generation||!verified||SystemClock.elapsedRealtime()-lastFrame<100)return;
                    byte[] bytes=previewJpeg(img);
                    rotation=angle(r);frame=bytes;sequence++;lastFrame=SystemClock.elapsedRealtime();state="ready";
                }catch(Exception ignored){ }
            },handler);
            photo.setOnImageAvailableListener(reader->{
                try(Image img=reader.acquireNextImage()){
                    if(img==null||!current(t)||attempt!=generation||!capturing)return;
                    ByteBuffer b=img.getPlanes()[0].getBuffer();byte[] bytes=new byte[b.remaining()];b.get(bytes);
                    pendingStill=bytes;jpegTimestamp=img.getTimestamp();publishStill();
                }catch(Exception ex){capturing=false;still=null;}
            },handler);
            manager.openCamera(r.id,new CameraDevice.StateCallback(){
                @Override public void onOpened(CameraDevice d){
                    if(!current(t)||attempt!=generation){d.close();return;}device=d;
                    try{
                        OutputConfiguration a=new OutputConfiguration(preview.getSurface()),b=new OutputConfiguration(photo.getSurface());
                        if(r.physical!=null){a.setPhysicalCameraId(r.physical);b.setPhysicalCameraId(r.physical);}
                        Executor ex=handler::post;
                        d.createCaptureSession(new SessionConfiguration(SessionConfiguration.SESSION_REGULAR,Arrays.asList(a,b),ex,new CameraCaptureSession.StateCallback(){
                            @Override public void onConfigured(CameraCaptureSession s){
                                if(!current(t)||attempt!=generation||device!=d){s.close();return;}session=s;
                                try{
                                    CaptureRequest.Builder q=d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                    q.addTarget(preview.getSurface());configure(q,r);
                                    
                                    s.setRepeatingRequest(q.build(),new CameraCaptureSession.CaptureCallback(){
                                        @Override public void onCaptureCompleted(CameraCaptureSession cs,CaptureRequest req,TotalCaptureResult result){
                                            if(!current(t)||attempt!=generation||session!=cs)return;
                                            verified=verifyRoute(r,cs,result);
                                        }
                                    },handler);
                                    handler.postDelayed(()->{if(current(t)&&attempt==generation&&session==s&&!"ready".equals(state))openNext(t,choices,index+1,edge);},2600);
                                }catch(Exception e){openNext(t,choices,index+1,edge);}
                            }
                            @Override public void onConfigureFailed(CameraCaptureSession s){s.close();if(current(t)&&attempt==generation&&device==d)openNext(t,choices,index+1,edge);}
                        }));
                    }catch(Exception ex){openNext(t,choices,index+1,edge);}
                }
                @Override public void onDisconnected(CameraDevice d){d.close();if(current(t)&&attempt==generation&&device==d)fail(t,"Camera đã ngắt.");}
                @Override public void onError(CameraDevice d,int n){d.close();if(current(t)&&attempt==generation&&(device==null||device==d))openNext(t,choices,index+1,edge);}
            },handler);
        }catch(Exception ex){openNext(t,choices,index+1,edge);}
    }
    private static byte[] previewJpeg(Image img){
        int w=img.getWidth(),h=img.getHeight();
        if(w%2!=0||h%2!=0)throw new IllegalArgumentException("YUV preview dimensions");
        byte[] data=new byte[w*h*3/2];Image.Plane[] planes=img.getPlanes();
        for(int k=0;k<3;k++){
            ByteBuffer src=planes[k].getBuffer();int row=planes[k].getRowStride(),pixel=planes[k].getPixelStride();
            int pw=k==0?w:w/2,ph=k==0?h:h/2;
            int base=k==0?0:w*h+(k==1?1:0),step=k==0?1:2;
            for(int y=0;y<ph;y++)for(int x=0;x<pw;x++)data[base+(y*pw+x)*step]=src.get(y*row+x*pixel);
        }
        ByteArrayOutputStream out=new ByteArrayOutputStream(w*h/3);
        if(!new YuvImage(data,ImageFormat.NV21,w,h,null).compressToJpeg(new Rect(0,0,w,h),75,out))throw new IllegalStateException("YUV preview encode");
        return out.toByteArray();
    }
    private static boolean verifyRoute(Route r,CameraCaptureSession cs,TotalCaptureResult result){
        if(r.zoom<.99f&&Build.VERSION.SDK_INT>=30){
            Float actual=result.get(CaptureResult.CONTROL_ZOOM_RATIO);
            return actual!=null&&actual<.99f&&Math.abs(actual-r.zoom)<.08f;
        }
        if(r.physical!=null)return result.getPhysicalCameraResults().containsKey(r.physical);
        return cs.getDevice().getId().equals(r.id)&&wideFov(r.fov);
    }
    private void publishStill(){
        if(pendingStill!=null&&jpegTimestamp==verifiedTimestamp&&capturing){
            still=pendingStill;pendingStill=null;capturing=false;
        }
    }
    private void configure(CaptureRequest.Builder q,Route r){
        q.set(CaptureRequest.CONTROL_MODE,CaptureRequest.CONTROL_MODE_AUTO);
        if(Build.VERSION.SDK_INT>=30&&r.zoom<.99f)q.set(CaptureRequest.CONTROL_ZOOM_RATIO,r.zoom);
    }
    String status(String t){
        if(!current(t))return "{\"state\":\"closed\"}";
        try{return new JSONObject().put("state",state).put("error",error).put("sequence",sequence).put("rotation",rotation)
                .put("captureRotation",photoAngle).put("capturing",capturing).put("zoom",route==null?1:route.zoom)
                .put("fov",route==null?0:route.fov).toString();}catch(Exception e){return "{}";}
    }
    String previewFrame(String t,long after){
        byte[] b=frame;return current(t)&&sequence>after&&b!=null?Base64.encodeToString(b,Base64.NO_WRAP):"";
    }
    synchronized boolean capture(String t,int quality){
        if(!current(t)||!"ready".equals(state)||capturing)return false;
        still=null;capturing=true;photoAngle=rotation;final long shot=++shotGeneration;
        handler.post(()->{
            if(!current(t)||session==null||!verified){capturing=false;return;}
            pendingStill=null;jpegTimestamp=-1;verifiedTimestamp=-2;
            try{
                CaptureRequest.Builder q=device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
                q.addTarget(photo.getSurface());configure(q,route);
                q.set(CaptureRequest.JPEG_QUALITY,(byte)Math.max(70,Math.min(100,quality)));
                q.set(CaptureRequest.JPEG_ORIENTATION,0);
                session.capture(q.build(),new CameraCaptureSession.CaptureCallback(){
                    @Override public void onCaptureCompleted(CameraCaptureSession s,CaptureRequest req,TotalCaptureResult result){
                        if(!current(t)||shot!=shotGeneration||!capturing)return;
                        if(!verifyRoute(route,s,result)){capturing=false;pendingStill=null;return;}
                        CaptureResult stampResult=route.physical!=null?result.getPhysicalCameraResults().get(route.physical):result;
                        Long stamp=stampResult==null?null:stampResult.get(CaptureResult.SENSOR_TIMESTAMP);
                        if(stamp==null){capturing=false;return;}verifiedTimestamp=stamp;publishStill();
                    }
                    @Override public void onCaptureFailed(CameraCaptureSession s,CaptureRequest req,CaptureFailure f){if(current(t)&&shot==shotGeneration)capturing=false;}
                },handler);
                handler.postDelayed(()->{if(current(t)&&shot==shotGeneration&&capturing){capturing=false;still=null;pendingStill=null;}},7000);
            }catch(Exception e){capturing=false;}
        });return true;
    }
    synchronized String takeStill(String t){
        if(!current(t)||still==null)return "";byte[] b=still;still=null;return Base64.encodeToString(b,Base64.NO_WRAP);
    }
    private void fail(String t,String reason){if(!current(t))return;state="error";error=reason;closeHardware();}
    synchronized void stop(String t){
        if(t!=null&&!current(t))return;token="";shotGeneration++;state="idle";frame=null;still=null;capturing=false;handler.post(this::closeHardware);
    }
    void shutdown(){stop(null);thread.quitSafely();}
    private void closeHardware(){
        if(session!=null){try{session.close();}catch(Exception ignored){}session=null;}
        if(device!=null){try{device.close();}catch(Exception ignored){}device=null;}
        if(preview!=null){try{preview.close();}catch(Exception ignored){}preview=null;}
        if(photo!=null){try{photo.close();}catch(Exception ignored){}photo=null;}
        verified=false;
    }
}
