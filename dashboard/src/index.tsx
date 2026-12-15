// Async boundary cho Module Federation.
// Entry KHÔNG được import React / shared module trực tiếp ở đây: phải nạp
// bootstrap bằng dynamic import để MF runtime init xong share scope trước,
// nếu không sẽ lỗi RUNTIME-006 (loadShareSync) và trang trắng.
// Mọi setup (Astryx CSS, Theme, ReactDOM) nằm trong ./bootstrap.
import('./bootstrap');
