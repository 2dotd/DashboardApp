// Async boundary cho Module Federation.
// Entry phải nạp bootstrap bằng dynamic import để MF runtime khởi tạo xong
// trước khi React / shared module được require (tránh lỗi RUNTIME-006).
import('./bootstrap');
