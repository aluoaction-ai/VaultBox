export const SMTP_PRESETS = {
  qq: { name: 'QQ 邮箱', host: 'smtp.qq.com', port: 465, tls: 'implicit', auth: 'password' },
  netease: { name: '163 邮箱', host: 'smtp.163.com', port: 465, tls: 'implicit', auth: 'password' },
  gmail: { name: 'Gmail', host: 'smtp.gmail.com', port: 465, tls: 'implicit', auth: 'password' },
  outlook: { name: 'Outlook.com', host: 'smtp-mail.outlook.com', port: 587, tls: 'starttls', auth: 'oauth2' },
} as const
