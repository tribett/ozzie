import tseslint from "typescript-eslint";
export default tseslint.config(...tseslint.configs.recommended, { ignores: ["**/dist/**", "core/mcp/dist-share/**", "core/mcp/dist-shortcuts/**", "product/desktop/engine/dist-engine/**", "product/desktop/src-tauri/gen/android/app/src/androidTest/assets/**", "product/desktop/src-tauri/gen/android/app/build/**", "**/node_modules/**", "**/target/**"] });
