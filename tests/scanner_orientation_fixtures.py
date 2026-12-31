"""Synthetic text-only fixtures: no actual ID, barcode, name, number or portrait."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import sys
def make_fixtures(out):
    out=Path(out);out.mkdir(parents=True,exist_ok=True)
    fonts=Path('/usr/share/fonts/truetype/dejavu')
    def font(s,bold=False):
        return ImageFont.truetype(str(fonts/('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf')),s)
    def card(title,lines):
        im=Image.new('RGB',(1100,694),'#f4f5e8')
        d=ImageDraw.Draw(im)
        d.rectangle((12,12,1087,681),outline='#849999',width=3)
        d.text((50,45),'MẪU THỬ - KHÔNG CÓ GIÁ TRỊ',font=font(35,True),fill='#b03035')
        d.text((50,110),title,font=font(38,True),fill='#152c36')
        d.rectangle((48,198,250,430),fill='#d2dedc')
        d.text((72,288),'MẪU',font=font(33,True),fill='#596769')
        for i,line in enumerate(lines):
            d.text((290,205+i*72),line,font=font(30),fill='#17272f')
        d.text((50,600),'CHỈ DÙNG KIỂM THỬ PHẦN MỀM',font=font(31,True),fill='#6d222a')
        return im
    idcard=card('CĂN CƯỚC / IDENTITY CARD',['Họ và tên / Full name','Ngày sinh / Date of birth','Quốc tịch / Nationality','Nơi cư trú / Place of residence','Dữ liệu kiểm thử - không phải giấy tờ thật'])
    licence=card('GIẤY PHÉP LÁI XE',['Driving licence - SAMPLE','Họ và tên / Full name','Ngày cấp / Issued date','Hạng lái xe / Class','Tài liệu mẫu dùng kiểm thử'])
    doc=Image.new('RGB',(780,1100),'white');d=ImageDraw.Draw(doc)
    d.text((60,58),'CÔNG TY MẪU',font=font(39,True),fill='black')
    d.text((60,128),'THÔNG BÁO',font=font(48,True),fill='black')
    for i,line in enumerate(['Tài liệu kiểm thử phần mềm quét ảnh.','Nội dung chỉ sử dụng để đo chất lượng.','Chữ được đặt theo chiều đọc thông thường.','Giữ nguyên tài liệu gốc khi xử lý ảnh.','In bản sao trên giấy trắng rõ nét.','Không sử dụng thông tin cá nhân.','Kiểm tra khả năng nhận diện hướng chữ.','Chỉ dùng cho mục đích thử nghiệm.']):
        d.text((60,240+i*82),line,font=font(27),fill='black')
    for name,img in [('id',idcard),('licence',licence),('document',doc)]:
        for turn in (0,90,180,270):
            img.rotate(-turn,expand=True).save(out/f'{name}-{turn}.png')
    Image.new('RGB',(1100,694),'white').save(out/'blank.png')
    idcard.filter(ImageFilter.GaussianBlur(20)).rotate(180).save(out/'blurred.png')
    # Photographic import fixture: fully bounded card on a dark background.
    rotated=idcard.rotate(180,expand=True)
    photo=Image.new('RGB',(1400,1000),'#373d40');photo.paste(rotated,(150,153));photo.save(out/'photograph.jpg',quality=96)
if __name__=='__main__': make_fixtures(sys.argv[1])
