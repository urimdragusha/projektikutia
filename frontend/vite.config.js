import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Në build të produksionit injektohet një Content-Security-Policy strikte.
 * (Në dev nuk vendoset, sepse HMR i Vite-it kërkon skripte inline.)
 */
function cspPlugin(apiOrigin) {
  const connect = ["'self'", apiOrigin].filter(Boolean).join(' ');
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'sems-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const backend = env.VITE_BACKEND_PROXY || 'http://localhost:4000';
  let apiOrigin = '';
  try {
    if (env.VITE_API_URL) apiOrigin = new URL(env.VITE_API_URL).origin;
  } catch {
    /* injorohet */
  }

  return {
    plugins: [react(), tailwindcss(), cspPlugin(apiOrigin)],
    server: {
      port: 5173,
      strictPort: true,
      // Proxy: frontend-i dhe API-ja ndajnë të njëjtën origjinë => cookie SameSite=Strict funksionon pastër.
      proxy: { '/api': { target: backend, changeOrigin: false } },
    },
    preview: { port: 5173, strictPort: true, proxy: { '/api': { target: backend } } },
    build: {
      sourcemap: false,
      // ethers + react në chunk-e të veçanta (cache më i mirë, pa paralajmërim madhësie)
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'ethers', test: /node_modules[\\/](ethers|@noble|@adraffy)/ },
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
