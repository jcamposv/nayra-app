import { createRequire, registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Los tests de Node normalmente no pasan por el compilador de React que
// habilita Expo. Aplicarlo al hook reproduce su memoización de producción.
export function compileTodayDataForTest() {
  const require = createRequire(import.meta.url);
  const expoRequire = createRequire(require.resolve("babel-preset-expo"));
  const babel = expoRequire("@babel/core");
  const hook = new URL("../../src/lib/studio/use-today-data.ts", import.meta.url);
  registerHooks({
    load(url, context, next) {
      if (url !== hook.href) return next(url, context);
      const compiled = babel.transformFileSync(fileURLToPath(hook), {
        babelrc: false,
        configFile: false,
        plugins: [
          expoRequire.resolve("babel-plugin-react-compiler"),
          expoRequire.resolve("@babel/plugin-syntax-typescript"),
        ],
      }).code;
      if (!compiled.includes("react/compiler-runtime")) throw new Error("The Today hook was not compiled");
      const { outputText } = ts.transpileModule(compiled, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      });
      return { shortCircuit: true, format: "module", source: outputText };
    },
  });
}
