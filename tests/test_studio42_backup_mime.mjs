import assert from 'node:assert/strict';
import {mediaExtension,stampedArchiveMime} from '../studio-ui/src/services/mediaExtensions.ts';
const cases={jpeg:'image/jpeg',jpg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif',avif:'image/avif',gif:'image/gif',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',m4v:'video/x-m4v','3gp':'video/3gpp',ogv:'video/ogg'};
for(const [ext,mime] of Object.entries(cases)){
 const kind=mime.startsWith('video/')?'video':'photo';
 assert.equal(stampedArchiveMime(`media/0007_stamped.${ext}`,`media/0007.${mediaExtension(mime,kind)}`),mime);
}
for(const invalid of ['media/0006_stamped.jpg','../media/0007_stamped.jpg','media/0007_stamped.pdf','media/0007_stamped.jpg?x=1']){
 assert.throws(()=>stampedArchiveMime(invalid,'media/0007.jpg'),undefined,invalid);
}
console.log('PASS TEST42: 14 stamped formats round-trip without MIME forgery, mismatch/zip traversal rejected');

// Export must never announce success for an archive its own restore rejects by size/count.
const {readFileSync}=await import('node:fs');
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const backup=read('studio-ui/src/services/projectBackup.ts');
assert.ok(backup.includes('items.length>MAX_ARCHIVE_ITEMS')&&backup.includes('manifest.items.length>MAX_ARCHIVE_ITEMS')&&backup.includes('archive.size>MAX_ARCHIVE_BYTES'));
const scan=read('studio-ui/src/components/scanner/DocumentScannerScreen.tsx');
assert.ok(scan.includes('targets.length>MAX_SCAN_BACKUP_PAGES')&&scan.includes('parsed.pages.length>MAX_SCAN_BACKUP_PAGES'));
assert.ok(scan.includes('archive.size>MAX_SCAN_BACKUP_BYTES')&&scan.includes('file.size>MAX_SCAN_BACKUP_BYTES'));
assert.ok(scan.includes('p.original.size>MAX_SCAN_ORIGINAL_BYTES')&&scan.includes('raw.size>MAX_SCAN_ORIGINAL_BYTES'));
assert.ok(scan.includes('const targets=selectedOnly?chosen:pages;')&&scan.includes('backupScans(true)')&&scan.includes('for(const p of targets)'));
console.log('PASS backup export/restore guard wiring and explicit selected scan backup');
