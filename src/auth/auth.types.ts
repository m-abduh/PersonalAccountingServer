export type JwtPayload = { sub: string; email: string; name: string };

export type GoogleProfile = {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
};
