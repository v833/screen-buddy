# Screen Buddy

macOS desktop companion MVP with:

- Electron + React + TypeScript shell
- Built-in Live2D Haru overlay with fallback animated avatar
- Periodic screen observation and OCR
- Cloud multimodal assistant orchestration
- Swift helper for permissions and active app metadata

## Quick start

1. Install dependencies with `npm install`.
2. Build the macOS helper with `npm run helper:build --workspace @screen-buddy/desktop`.
3. Start the app with `npm run dev`.

## Environment

Create either workspace-root `.env` or `apps/desktop/.env` with:

```bash
OPENAI_API_KEY=your_key
OPENAI_MODEL=gpt-4.1-mini
OPENAI_BASE_URL=https://api.openai.com/v1
LIVE2D_MODEL_JSON=/absolute/path/to/model.model3.json
```

`apps/desktop/.env` overrides the root `.env` when both exist.

If the model path is omitted, the app uses the built-in official `Haru` sample model bundled in `apps/desktop/public/live2d/Haru`.
