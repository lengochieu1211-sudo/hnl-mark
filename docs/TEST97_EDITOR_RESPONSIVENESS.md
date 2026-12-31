# TEST97 — Chỉnh ảnh thường phản hồi khi xoay/lật
- Nguyên nhân trong TEST96: mỗi lần xoay/lật tạo hai JPEG preview, decode toàn ảnh hai lần, chờ 100 ms; URL cũ bị revoke khi bắt đầu xử lý. Cạnh tranh với lưu IndexedDB thành hàng chờ. Nhấn liên tục còn có thể lấy state cũ.
- Decode ảnh gốc đúng một lần, cache raster 1440px; xóa thông minh cache theo thay đổi thực tế, xem trước crop/xoay/lật trực tiếp vào canvas, không tạo JPEG/không decode lại. HD xử lý trễ riêng, hủy lịch cũ; filter CSS tương tác tức thời. Giữ thông số hình học đầu ra/stamp và ảnh gốc. Synchronous draft/history tránh mất nhấn nhanh, undo/reset vẫn lưu theo cơ chế cũ. Không chuyển sang chỉnh scanner.
- Full UI fixture: 5 lần xoay + 3 lần lật trong một frame, kỳ vọng 90° + lật; không decode lặp; pixel khớp export; kiểm hoàn tác/khôi phục.
- DEV TEST97 .trial2597, PROD giữ nguyên. Các workflow scan giấy cũ, camera, OCR, PDF/ZIP, batch và editor chạy lại; Redmi thật chưa nghiệm thu.
