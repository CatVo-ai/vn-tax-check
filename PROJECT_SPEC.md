# Project Specification: Cổng Tra Cứu Tình Trạng Thuế & Xuất Cảnh Cho Kiều Bào (VN Tax & Exit Status Checker)

## 1. Mục tiêu hệ thống
Xây dựng Web App (PWA, Mobile-First) giúp người Việt định cư tại nước ngoài (đặc biệt là kiều bào lớn tuổi tại Mỹ) kiểm tra nhanh xem hồ sơ định danh cũ tại Việt Nam có nằm trong danh sách **tạm hoãn xuất cảnh** hoặc **cảnh báo sắp tạm hoãn xuất cảnh** do nợ thuế hay không, ngay cả khi đã quên số CMND cũ và chỉ nhớ Họ tên tiếng Việt + Tỉnh/Thành phố từng cư trú.

## 2. Nguyên tắc bảo mật & Tuân thủ bắt buộc (Zero-Retention Privacy & Human-in-the-Loop)
- **KHÔNG** sử dụng cơ sở dữ liệu (không PostgreSQL, không SQLite, không Redis lưu đĩa, không ghi log dữ liệu đầu vào).
- Mọi thông tin người dùng nhập (Họ tên, CMND, Mã số thuế) chỉ tồn tại trên RAM trong vòng đời của 1 HTTP request và tự động hủy ngay sau khi trả JSON về client.
- **Xác thực CAPTCHA thủ công (Hướng 1 — Human-in-the-Loop):** Không sử dụng công cụ giải CAPTCHA tự động. Hệ thống tải ảnh CAPTCHA từ phiên tra cứu trực tiếp để hiển thị phóng to, hỗ trợ tăng độ tương phản trên trình duyệt cho người lớn tuổi dễ nhìn và tự nhập tay. Phiên cookie tạm thời trên RAM tự hủy ngay sau lần tra cứu hoặc sau tối đa 180 giây.
- **OCR giấy tờ 100% tại trình duyệt:** Tính năng quét ảnh giấy tờ cũ (`tesseract.js` với `vie+eng`) chạy hoàn toàn ở client-side, tuyệt đối không gửi file ảnh lên backend.

## 3. Tech Stack
- **Backend:** Python 3.11+, FastAPI, `httpx` (quản lý phiên bất đồng bộ trên RAM), `beautifulsoup4` + `lxml`, `unidecode`, `slowapi` (rate limiting chống lạm dụng IP), `Pillow` (chỉ dùng tạo ảnh mã xác nhận mẫu khi chạy chế độ mô phỏng kiểm thử giao diện).
- **Frontend:** React (Vite), Tailwind CSS, `lucide-react`, `tesseract.js`.
- **Triển khai:** Docker & Docker Compose (kèm Nginx reverse proxy).

## 4. Chi tiết luồng xử lý Backend (`backend/app/services/`)

### Phiên CAPTCHA tạm thời (`captcha_session.py`)
- Khởi tạo `httpx.AsyncClient` giữ cookie phiên với `http://tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp`, trích xuất đường dẫn ảnh CAPTCHA và trả ảnh Base64 về giao diện để người dùng tự nhập.
- Bộ dọn dẹp nền xóa toàn bộ phiên quá hạn (> 180 giây) trên RAM; phiên được hủy ngay lập tức ngay khi thực hiện tra cứu (`one-time consumption`).
- Trường hợp cổng Thuế chặn kết nối từ IP quốc tế hoặc bảo trì, hệ thống thông báo rõ ràng trạng thái kết nối thực tế và cho phép người dùng tra cứu trực tiếp hoặc bật chế độ mô phỏng giao diện (có gắn nhãn mô phỏng minh bạch).

### Luồng A: Tìm lại Mã số thuế từ thông tin tối thiểu (`mst_lookup.py`)
- **Đầu vào:** `session_id`, `captcha_code` (người dùng tự nhập), `full_name` (bắt buộc), `province_code` (tùy chọn), `old_id` (tùy chọn).
- **Cơ chế:**
  1. Gửi dữ liệu form cùng mã CAPTCHA người dùng nhập lên phiên GDT hiện hành.
  2. Parse bảng kết quả HTML bằng BeautifulSoup để trích xuất: `Mã số thuế (MST)`, `Tên người nộp thuế`, `Cơ quan thuế quản lý`, `Trạng thái hoạt động`.
  3. Đối chiếu và xếp hạng độ khớp theo tên tiếng Việt chuẩn hóa (`vn_text.py`) và địa bàn Cơ quan thuế theo Tỉnh/Thành phố.

### Luồng B: Kiểm tra danh sách Tạm hoãn xuất cảnh (`exit_ban_lookup.py`)
- **Đầu vào:** Danh sách `MST` thu được từ Luồng A (và/hoặc `old_id`, `full_name`).
- **Cơ chế:**
  1. Truy vấn đồng thời (`asyncio.gather`) 2 cổng công khai của Tổng cục Thuế:
     - Cổng 1 (Thông báo tạm hoãn xuất cảnh): `https://www.gdt.gov.vn/wps/portal/Home/nt/xc`
     - Cổng 2 (Thông báo đôn đốc / cảnh báo sắp tạm hoãn xuất cảnh): `https://www.gdt.gov.vn/wps/portal/Home/nt/se`
  2. Trích xuất thông báo liên quan (Số thông báo, Ngày ban hành, Cơ quan thuế ban hành, Ghi chú).
  3. Trả về trạng thái rõ ràng: `CLEAR`, `WARNING_30D`, `RESTRICTED`, hoặc `MANUAL_CHECK_NEEDED` (khi cổng công khai yêu cầu kiểm tra trực tiếp từ mạng trong nước).

## 5. Thiết kế UI/UX Frontend (`frontend/src/`)
- **Đối tượng sử dụng:** Kiều bào lớn tuổi dùng điện thoại -> Cỡ chữ tối thiểu `18px`, nút bấm cao tối thiểu `56px`, phông chữ tiếng Việt `Be Vietnam Pro` rõ dấu, độ tương phản cao.
- **Giao diện 1 màn hình duy nhất gồm 3 phần:**
  1. **Quét giấy tờ cũ (Tùy chọn, 100% trên trình duyệt):** Đọc ảnh giấy khai sinh, CMND 9 số, bằng lái, hộ khẩu cũ bằng `tesseract.js` (`vie+eng`) để tự động điền Họ tên và số giấy tờ.
  2. **Form nhập liệu & Mã xác nhận phóng to:** Họ và tên tiếng Việt trước đây, Tỉnh/Thành phố (63 tỉnh thành), Số CMND/CCCD cũ (tùy chọn), và khung hiển thị ảnh CAPTCHA phóng to kèm nút đổi mã / tăng tương phản.
  3. **Thẻ kết quả & Hướng dẫn Ủy quyền:** Hiển thị Mã số thuế, trạng thái xuất cảnh, hộp lưu ý trường hợp đã đổi tên tiếng Anh trên hộ chiếu Mỹ và Modal mẫu **Giấy ủy quyền** kiểm tra trực tiếp tại Chi cục Thuế.
