# Cổng Tra Cứu Tình Trạng Thuế & Xuất Cảnh Cho Kiều Bào (`vn-tax-check`)

Ứng dụng Web Mobile-First (chữ lớn `>= 18px`, độ tương phản cao) hỗ trợ bà con Việt kiều tại Mỹ kiểm tra nhanh Mã số thuế cá nhân cũ và danh sách công khai **tạm hoãn / sắp tạm hoãn xuất cảnh do nợ thuế** tại Việt Nam.

- **Web công khai (GitHub Pages):** `https://catvo-ai.github.io/vn-tax-check/`
- **Triển khai trọn bộ Backend Python FastAPI + Frontend lên Render (Miễn phí):**
  `https://render.com/deploy?repo=https://github.com/CatVo-ai/vn-tax-check`

## Nguyên tắc bảo mật Zero-Retention
- **Không sử dụng cơ sở dữ liệu** (không PostgreSQL, không SQLite, không ghi log truy vấn).
- **Quét giấy tờ cũ 100% tại trình duyệt (`tesseract.js` `vie+eng`)**: Ảnh CMND 9 số, giấy khai sinh cũ, sổ hộ khẩu chỉ xử lý ngay trên điện thoại người dùng, tuyệt đối không tải lên máy chủ.
- **Xác thực CAPTCHA thủ công (Human-in-the-Loop)**: Phóng to và hỗ trợ tăng độ tương phản ảnh mã xác nhận để người lớn tuổi tự nhập tay.

## Chạy bằng Docker Compose
```bash
docker compose up --build -d
```
Sau khi khởi động, mở `http://localhost:8080`.
