# HANDOFF — CalmaDosis (Web + Android + MongoDB Atlas)

## 1. Decisiones de arquitectura y producto
- **Objetivo principal:** Aplicación **Android** (empaquetada con **Capacitor**) manteniendo compatibilidad total con la **versión Web** (Vite + React + TypeScript + Tailwind CSS).
- **Persistencia en la nube:** **MongoDB Atlas** mediante un backend **Node.js + Express + Mongoose** (`server/`), con estrategia **offline-first** en el cliente (`localStorage` + `@capacitor/preferences` + reintento automático al recuperar conexión).
- **Terminología unificada:** Se reemplazó toda referencia visible de *"stock"* por **"botiquín"** en la interfaz en español.
- **Accesibilidad para personas mayores (Android + Web):**
  - El paciente ve cuántas pastillas quedan en su **botiquín** (tarjeta principal y lista diaria) para poder verificar físicamente su pastillero.
  - Botones principales de `60px` de alto con separación `gap-4`, alto contraste (`slate-700`/`slate-800`) y `aria-label` completos para **TalkBack**.
  - Lectura en voz alta (**Text-to-Speech** en español) mediante el botón **"Escuchar"** y vibración suave (**Haptics**) al confirmar o posponer tomas.
  - Manejo predecible del botón/gesto **Atrás** de Android y soporte de áreas seguras (`viewport-fit=cover`, `pt-safe`, `pb-safe`).

---

## 2. Cambios realizados
### Backend (`server/`)
- `server/db.ts`: Conexión a MongoDB Atlas con Mongoose (`MONGODB_URI`).
- `server/models.ts`: Modelos Mongoose (`PillboxAccount`, `Medication`, `DoseLog`, `ActivityEvent`, `DeviceToken`) con índice único compuesto en `DoseLog` para idempotencia.
- `server/index.ts`: API REST con Express + CORS para Web y Capacitor (`GET /api/health`, `GET /api/state`, `PUT /api/state`, `POST /api/devices`).
- `.env.example`: Actualizado con `MONGODB_URI`, `PORT`, `CORS_ORIGINS` y `VITE_API_URL`.

### Capa Android (Capacitor) y sincronización
- `capacitor.config.ts`: Configuración Android (`com.calmadosis.app`) y notificaciones locales.
- `src/services/nativeBridge.ts`: Puente Android/Web para notificaciones locales diarias (`@capacitor/local-notifications`), botón Atrás (`@capacitor/app`), háptica (`@capacitor/haptics`) y voz (`speechSynthesis`).
- `src/services/syncService.ts`: Caché nativa (`@capacitor/preferences`) + sincronización debounced con `PUT /api/state` y cola offline.
- `src/App.tsx`: Integración de hidratación, sincronización, notificaciones locales, botón Atrás de Android y limpieza de temporizadores.

### UI, Accesibilidad y Motor de reglas
- `src/components/PatientView.tsx`: Botón **"Escuchar"** (TTS), contador de **botiquín** visible en tarjeta principal y lista diaria, áreas seguras (`pt-safe`) y mejoras de contraste/TalkBack.
- `src/components/CaregiverView.tsx`, `CaregiverOverview.tsx`, `CaregiverStock.tsx`, `CaregiverHistory.tsx`, `RestockModal.tsx`, `MedicationModal.tsx`: Reemplazo de *"stock"* por **"botiquín"** y `pb-safe` en barra móvil.
- `src/components/PinModal.tsx`: Alineado a 4 dígitos (`maxLength={4}`) y cierre con tecla `Escape`.
- `src/utils/pillboxEngine.ts` y `src/types/pillbox.ts`: Corrección de restauración exacta de unidades al deshacer una toma (`deductedUnits`).
- `package.json`: Limpieza de dependencias sin uso, instalación de Mongoose, CORS y plugins de Capacitor, y scripts `server`, `test`, `cap:sync`, `cap:android`.

---

## 3. Verificación actual
- `npm run lint` (`tsc --noEmit`): OK
- `npm test` (`src/utils/pillboxEngine.test.ts`): 8/8 tests pasando
- `npm run build` (`vite build`): OK

---

## 4. Próximos pasos recomendados en Antigravity IDE
1. **Configurar `.env`:** Copiar `.env.example` a `.env` y colocar tu `MONGODB_URI` real de MongoDB Atlas, luego probar `npm run server`.
2. **Generar proyecto Android nativo:**
   ```bash
   npx cap add android
   npm run cap:sync
   npm run cap:android
   ```
3. **Sonidos personalizados en Android:** Agregar un archivo `.wav`/`.mp3` suave en `android/app/src/main/res/raw/` y referenciarlo en el canal de notificaciones de `src/services/nativeBridge.ts`.
4. **Push al cuidador (FCM):** Integrar Firebase Cloud Messaging en Android y un job/cron en `server/` para notificar al cuidador cuando una toma pase a estado `overdue`.
5. **Funcionalidades adicionales:** Exponer pausar/reactivar medicamentos (`active: false`), soportar frecuencias semanales/días alternos y añadir autenticación/vinculación por código o QR entre paciente y cuidador.
