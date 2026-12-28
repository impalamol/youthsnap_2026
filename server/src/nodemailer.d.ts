/** The little we use of it. */
declare module 'nodemailer' {
  interface Transporter {
    sendMail(mail: { from: string; to: string; subject: string; text: string }): Promise<unknown>;
  }
  export function createTransport(options: {
    host: string;
    port: number;
    secure: boolean;
    requireTLS: boolean;
    auth: { user: string; pass: string };
    pool: boolean;
    connectionTimeout: number;
    greetingTimeout: number;
    socketTimeout: number;
  }): Transporter;
}
