import { defineConfig } from 'vite';

// host: true lets you open it from a phone on the same wifi.
export default defineConfig({ server: { host: true, port: 5173, strictPort: true } });
