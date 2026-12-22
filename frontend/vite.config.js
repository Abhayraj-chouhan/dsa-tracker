import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('firebase')) return 'firebase-vendor';
          if (id.includes('d3-')) return 'd3-vendor';
          if (id.includes('recharts') || id.includes('victory-vendor')) return 'recharts-vendor';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) return 'react-vendor';
        },
      },
    },
  },
  server: {
    proxy: {
      // Route all /api requests to the Express backend
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      // Keep LeetCode proxy as a fallback for direct client-side requests
      '/leetcode-proxy': {
        target: 'https://leetcode.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/leetcode-proxy/, ''),
        headers: {
          'Origin': 'https://leetcode.com',
          'Referer': 'https://leetcode.com/'
        }
      }
    }
  }
})
