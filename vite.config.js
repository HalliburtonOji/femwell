import base44 from "@base44/vite-plugin"
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
// The Base44 page catalogue is generated. Keep its aliases and rollbacks
// intact, but let Vite split each page at its existing import boundary.
function splitPageImports() {
  return {
    name: "femwell-page-imports",
    enforce: "pre",
    transform(source, id) {
      if (!id.endsWith("/src/pages.config.js")) return;
      const code = source.replace(
        /^import (\w+) from (["']\.\/(?:pages|components)\/[^"']+["']);?([ \t]*\/\/.*)?$/gm,
        (_, name, path, comment = "") => `const ${name} = lazyPage(() => import(${path}));${comment}`,
      );
      if (code !== source) return `import { lazy as lazyPage } from "react";\n${code}`;
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (command === 'build' && !env.VITE_BASE44_APP_ID?.trim()) {
    throw new Error('VITE_BASE44_APP_ID is required for a release build. Set it in .env.local or the build environment before publishing.');
  }
  return {
  logLevel: 'error', // Suppress warnings, only show errors
  plugins: [
    splitPageImports(),
    base44({
      // Support for legacy code that imports the base44 SDK with @/integrations, @/entities, etc.
      // can be removed if the code has been updated to use the new SDK imports from @base44/sdk
      legacySDKImports: process.env.BASE44_LEGACY_SDK_IMPORTS === 'true',
      hmrNotifier: true,
      navigationNotifier: true,
      analyticsTracker: true,
      visualEditAgent: true
    }),
    react(),
  ]
  };
});
