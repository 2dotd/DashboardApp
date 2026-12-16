export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar_url?: string;
}

export interface AuthLoginResponse {
  ok?: boolean;
  token?: string;
  user?: AuthUser;
}

export interface AuthMeResponse {
  ok?: boolean;
  user?: AuthUser;
}
