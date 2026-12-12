# Recuerdiko

Recuerdiko (MVP) envía recordatorios automáticos de citas por WhatsApp con botones **Confirmo / Cancelo**, sincronizados con Google Calendar. Pensado para una terapeuta (piloto) y para cumplir el RGPD desde el principio.

## Cómo funciona

1. Cada 5 minutos lee el Google Calendar de la terapeuta (próximos 7 días).
2. Una cita es cualquier evento con hora que lleve un móvil en el título o la descripción, por ejemplo `Ana García 612 345 678` o `Tel: +34 612 345 678`. Los eventos sin teléfono se ignoran (reuniones, comidas…).
3. 24 h antes (configurable) envía la plantilla oficial de WhatsApp con dos botones.
4. Cuando el paciente pulsa un botón:
   - la cita cambia de estado en el panel,
   - el evento del calendario se marca con ✅ (verde) o ❌ (rojo), y con ⏳ (amarillo) mientras espera respuesta,
   - el paciente recibe un mensaje de agradecimiento con el nombre de la consulta (gratis, dentro de la ventana de 24 h),
   - si cancela, o escribe algo que la app no entiende, la terapeuta recibe un aviso en su Google Calendar (un evento corto con notificación al móvil, que no ocupa hueco).
5. Si la terapeuta mueve la cita, se vuelve a pedir confirmación. Si la borra, desaparece del panel.
6. El panel (`/`) muestra las citas por día, permite reenviar, y marcar a mano confirmada o cancelada (por si el paciente llama).

Sin dependencias externas: Node 22 (servidor HTTP y SQLite integrados).

## Probar en local sin cuentas

```bash
npm run demo        # abre http://localhost:3000 con datos inventados
npm test            # 12 pruebas del flujo completo
```

## Puesta en marcha real

### 1. WhatsApp Cloud API (Meta)
1. Crea una cuenta en [Meta Business](https://business.facebook.com) y una app de tipo *Business* en [developers.facebook.com](https://developers.facebook.com) con el producto **WhatsApp**.
2. Añade un número de teléfono que **no** esté usando la app normal de WhatsApp (puede ser un número nuevo o fijo).
3. Verifica el negocio (lleva unos días) para pasar del límite inicial de envíos.
4. Crea un **usuario del sistema** con permisos `whatsapp_business_messaging` y `whatsapp_business_management` y genera un token permanente → `WHATSAPP_TOKEN`.
5. Copia el *Phone number ID* → `WHATSAPP_PHONE_NUMBER_ID`, el *WhatsApp Business Account ID* → `WHATSAPP_WABA_ID` (al arrancar, la app se suscribe a esa cuenta para recibir los botones) y el *App secret* (Configuración → Básica) → `WHATSAPP_APP_SECRET`.
6. Crea la plantilla en WhatsApp Manager:
   - Nombre: `recordatorio_cita` · Categoría: **Utilidad** · Idioma: Español (`es`)
   - Cuerpo: `Hola {{1}}, te recordamos tu cita del {{2}} a las {{3}}. ¿Nos confirmas si vienes?`
   - Botones de respuesta rápida: `Confirmo` y `Cancelo` (en ese orden)
   - Versión 2 (recomendada), `recordatorio_cita_v2`: `Hola {{1}}, te recordamos tu cita con {{2}} el {{3}} a las {{4}}. ¿Nos confirmas si vienes?` y `WHATSAPP_TEMPLATE_BUSINESS=true`, `BUSINESS_NAME=...`.
   - Evita palabras como "terapia" o "consulta psicológica": así el mensaje no revela datos de salud.
7. Webhook: URL `https://TU-DOMINIO/webhooks/whatsapp`, token de verificación = `WHATSAPP_VERIFY_TOKEN`, suscríbete al campo **messages**.

### 2. Google Calendar
1. En [Google Cloud Console](https://console.cloud.google.com) crea un proyecto y activa **Google Calendar API**.
2. Pantalla de consentimiento OAuth: tipo *Externo*; añade el correo de la terapeuta como usuario de prueba (para el piloto no hace falta verificación de Google).
3. Credenciales → ID de cliente OAuth (aplicación web), URI de redirección `https://TU-DOMINIO/auth/google/callback` → `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
4. En el panel, pulsa **Conectar Google Calendar** con la cuenta de la terapeuta.

### 3. Despliegue en la UE
**Recomendado: Railway** (región EU West, Ámsterdam; plan Hobby ~5 $/mes con 5 GB de volumen incluidos). El repo ya trae `railway.toml`.

1. En [railway.com](https://railway.com) entra con GitHub y pasa al plan Hobby.
2. *New Project → Deploy from GitHub repo* → elige este repositorio (da acceso solo a este repo).
3. En el servicio: *Settings → Region* = **EU West (Amsterdam)**. *Settings → Networking → Generate Domain* (te da `https://algo.up.railway.app`).
4. Clic derecho en el servicio → *Attach volume* → ruta de montaje **`/data`**.
5. *Variables*: pega el contenido de tu `.env` con el *Raw Editor*, cambiando `BASE_URL` por el dominio del paso 3 y **quitando** `PORT` y `DB_PATH` (Railway pone el puerto y el Dockerfile ya apunta a `/data`).
6. Despliega y abre `https://TU-DOMINIO/healthz`: debe decir `ok`.
7. En *Usage* pon un límite de gasto (p. ej. 10 $) para no llevarte sorpresas.

Alternativa con Docker en cualquier servidor de la UE con disco persistente:

```bash
docker build -t recuerdiko .
docker run -d -p 3000:3000 -v citas-data:/data --env-file .env recuerdiko
```

Copia `.env.example` a `.env` y rellénalo. Deja `DRY_RUN=true` hasta comprobar que todo se ve bien, luego cámbialo a `false`.

## Instalar en Android

El panel es una app web instalable (PWA). En el móvil de la terapeuta:

1. Abrir la dirección del panel en Chrome y entrar con la contraseña (la sesión dura 180 días en ese móvil).
2. Menú ⋮ → **Instalar app** (o **Añadir a pantalla de inicio**). Aparece el icono de Recuerdiko y se abre a pantalla completa.

Para publicarla en Google Play se empaqueta como TWA (Trusted Web Activity) con [PWABuilder](https://www.pwabuilder.com) o Bubblewrap, apuntando al dominio definitivo. Después se ponen en Railway `ANDROID_PACKAGE` y `ANDROID_CERT_SHA256` (la huella del certificado de firma de Play Console) para que `/.well-known/assetlinks.json` enlace la app con el dominio y se abra sin barra del navegador. Los iconos se regeneran con `python3 scripts/make-icons.py`.

## RGPD
- Mensajes con el mínimo de datos: nombre de pila, fecha y hora. Nada sobre el motivo de la cita.
- Solo se guarda nombre, teléfono y horario; las citas se borran a los `RETENTION_DAYS` (30) días.
- Permiso de Google limitado a eventos del calendario (`calendar.events`).
- Panel con contraseña, webhook con firma verificada, teléfonos enmascarados en pantalla.
- Pendiente antes de vender: contrato de encargado del tratamiento con cada terapeuta, política de privacidad y registro de actividades. Meta actúa como subencargado (WhatsApp Business Terms).

## Siguiente fase (multiusuario y cobros)
- Varias terapeutas por instalación (tabla `accounts`, una conexión de Google por cuenta, un número de WhatsApp compartido o propio).
- Cobros con Stripe Billing. El precio escalonado (18 € → 15 € → 12 € desde el tercer mes) se puede hacer con *Subscription Schedules* de Stripe: una fase por precio. Si alguien cancela y vuelve, se le crea una suscripción nueva que empieza otra vez en la primera fase.
- Outlook / Microsoft 365, segundo recordatorio el mismo día, y aviso a la terapeuta cuando alguien cancela.
