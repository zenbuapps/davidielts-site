export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  TEACHER_EMAILS?: string;
  ZENBU_SITE_ORIGIN?: string;
  ZENBU_COURSE_IDS?: string;
  ZENBU_API_TOKEN?: string;
  TEST_ACCOUNT_EMAILS?: string;
  TEST_LOGIN_PASSCODE?: string;
  MAIL_FROM_NAME?: string;
  /** 只在本機 .dev.vars 設 "1"：驗證碼直接回在 API 回應裡，方便開發。正式環境不要設。 */
  DEV_SHOW_CODE?: string;
}

export type Role = 'student' | 'teacher';

export interface User {
  id: string;
  email: string;
  role: Role;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
