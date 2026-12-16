import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
    plugins: [react()],
    base: '/idea/',
    test: {
        environment: 'jsdom',
        setupFiles: './src/test/setup.js',
        exclude: [...configDefaults.exclude, 'npc/**'],
    },
})
