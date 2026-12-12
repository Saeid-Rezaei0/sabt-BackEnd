FROM node:25-alpine

ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false

WORKDIR /app

COPY package*.json ./
# --ignore-scripts: اسکریپت‌های نصب پکیج‌های شخص ثالث اجرا نمی‌شوند (امنیت زنجیره تأمین)
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY . .
# کد برنامه متعلق به root و فقط‌خواندنی برای کاربر اجرا؛ فقط پوشه آپلود قابل نوشتن است
RUN sed -i 's/\r$//' docker-entrypoint.sh \
  && rm -f .env .env.* 2>/dev/null; \
  mkdir -p uploads \
  && chown -R node:node uploads \
  && chmod -R a-w /app/config /app/controllers /app/middleware /app/models /app/routes /app/services /app/utils /app/scripts /app/migrations

USER node
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD wget -qO- http://127.0.0.1:${PORT:-4000}/health || exit 1

CMD ["sh", "./docker-entrypoint.sh"]
