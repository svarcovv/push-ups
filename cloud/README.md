# Сервер

Использую Node.js 24, SQLite и Nginx. Клуб рассчитан на семь человек.

## Запуск

В папке `cloud` выполни `pnpm install --frozen-lockfile` и `pnpm test`. Скопируй `.env.example` в `.env`, укажи адрес сайта, почту и пароль приложения. Запусти `pnpm start`.

Сайт слушает `127.0.0.1:3387`. Для входа нужен HTTPS. При `CLUB_MODE=setup` регистрация и доступ к дневнику закрыты.

## Установка на Ubuntu

1. Собери установщик через `python setup/build.py`, установи зависимости в `cloud` и скачай официальный архив `node-v24.24.0-linux-x64.tar.xz`.
2. Из корня проекта выполни `python cloud/package_vds.py node-v24.24.0-linux-x64.tar.xz dist`. Скрипт проверит SHA-256 архива.
3. Передай `dist/push-ups-vds.pyz` на сервер, сверь SHA-256 и запусти `sudo /usr/bin/python3 -I ./push-ups-vds.pyz --install`.
4. Для push-ups.fun направь записи A для `@` и `www` на сервер. Убедись, что установлены Nginx и Certbot, а порты 80 и 443 доступны.
5. Выполни `sudo /usr/bin/python3 -I /opt/push-ups/current/cloud/publish.py`. Пароль приложения Яндекса введи прямо в SSH. Чтобы настроить почту позже, пропусти её и повтори команду с `--mail`.

## Данные

Настройки лежат в `/etc/push-ups/club.env`. База и семь ежедневных копий находятся в `/var/lib/push-ups`. В копии не попадают активные сессии и привязки устройств.

Проверка сайта и таймера

```sh
curl -fsS http://127.0.0.1:3387/healthz
systemctl is-active push-ups.service push-ups-backup.timer
```
