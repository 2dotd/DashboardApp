export interface DauMucItem extends Record<string, unknown> {
  ma_dau_muc: string;
  ma_chi_dao: string;
  ten_viec: string;
  noi_dung_goc: string;
  ten_nguon: string;
  ten_nhom: string;
  ten_don_vi: string;
  nguoi_phu_trach: string;
  nguoi_ra_chi_dao: string;
  ngay_chi_dao: string;
  han_hien_thi: string;
  tinh_trang_han: string;
  trang_thai: string;
  uu_tien: number;
  loai_yeu_cau: string;
}

export interface CreateDauMucInput {
  ten_viec: string;
  ten_nguon: string;
  ten_nhom: string;
  ten_don_vi: string;
  nguoi_phu_trach: string;
  han_hien_thi: string;
  uu_tien: number;
}
