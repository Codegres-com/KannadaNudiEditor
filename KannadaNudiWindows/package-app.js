const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const WEB_DIR = path.join(ROOT_DIR, 'KannadaNudiWeb');
const WEB_CSPROJ = path.join(WEB_DIR, 'KannadaNudiWeb.csproj');
const WEB_PUBLISH_DIR = path.join(WEB_DIR, 'publish');
const WEB_PUBLISH_WWWROOT = path.join(WEB_PUBLISH_DIR, 'wwwroot');
const WIN_APP_DIR = path.join(__dirname, 'app');
const WIN_WWWROOT = path.join(WIN_APP_DIR, 'wwwroot');
const GLOBAL_KEYBOARD_CSPROJ = path.join(__dirname, 'GlobalKeyboard', 'KannadaNudiGlobalKeyboard.csproj');
const GLOBAL_KEYBOARD_OUT = path.join(WIN_APP_DIR, 'global-keyboard');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Source path does not exist: ${src}`);
  }
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    const entries = fs.readdirSync(src);
    for (const entry of entries) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function removeDirRecursive(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('======================================================');
console.log('  Packaging Kannada Nudi Web into Windows Application ');
console.log('======================================================');

console.log('\n[1/4] Publishing .NET Blazor WebAssembly project in Release mode...');
removeDirRecursive(WEB_PUBLISH_DIR); // publish never deletes files that were removed from the web app
try {
  // No .br / .gz copies: the local server never serves them, and compressing the models takes minutes.
  const publishCmd = `dotnet publish "${WEB_CSPROJ}" -c Release -o "${WEB_PUBLISH_DIR}" -p:CompressionEnabled=false`;
  console.log(`> ${publishCmd}`);
  execSync(publishCmd, { stdio: 'inherit', cwd: WEB_DIR });
} catch (err) {
  console.error('\nERROR: Failed to publish dotnet project.', err);
  process.exit(1);
}

console.log('\n[2/4] Cleaning previous app directory...');
removeDirRecursive(WIN_APP_DIR);
fs.mkdirSync(WIN_WWWROOT, { recursive: true });

console.log('\n[3/4] Copying published assets to KannadaNudiWindows/app/wwwroot...');
if (fs.existsSync(WEB_PUBLISH_WWWROOT)) {
  copyRecursive(WEB_PUBLISH_WWWROOT, WIN_WWWROOT);
  console.log('Successfully copied published wwwroot to app/wwwroot.');
} else {
  console.error(`\nERROR: Publish output not found at ${WEB_PUBLISH_WWWROOT}`);
  process.exit(1);
}

console.log('\n[4/4] Publishing Global Keyboard helper (F9 system-wide Kannada typing)...');
try {
  const publishCmd = `dotnet publish "${GLOBAL_KEYBOARD_CSPROJ}" -c Release -o "${GLOBAL_KEYBOARD_OUT}" -p:DebugType=none`;
  console.log(`> ${publishCmd}`);
  execSync(publishCmd, { stdio: 'inherit', cwd: path.dirname(GLOBAL_KEYBOARD_CSPROJ) });
} catch (err) {
  console.error('\nERROR: Failed to publish the Global Keyboard helper.', err);
  process.exit(1);
}

// Verification checks
const essentialFiles = [
  path.join(GLOBAL_KEYBOARD_OUT, 'KannadaNudiGlobalKeyboard.exe'),
  path.join(WIN_WWWROOT, 'index.html'),
  path.join(WIN_WWWROOT, '_framework', 'blazor.webassembly.js'),
  path.join(WIN_WWWROOT, 'lib', 'bootstrap', 'bootstrap.min.css'),
  path.join(WIN_WWWROOT, 'lib', 'bootstrap', 'bootstrap.bundle.min.js'),
  path.join(WIN_WWWROOT, 'lib', 'bootstrap-icons', 'bootstrap-icons.min.css'),
  path.join(WIN_WWWROOT, 'lib', 'katex', 'katex.min.css'),
  path.join(WIN_WWWROOT, 'lib', 'katex', 'katex.min.js'),
  path.join(WIN_WWWROOT, 'lib', 'docshift', 'docshift.min.js'),
  path.join(WIN_WWWROOT, 'lib', 'mammoth', 'mammoth.browser.min.js'),
  path.join(WIN_WWWROOT, 'lib', 'transformers', 'transformers.min.js'),
  path.join(WIN_WWWROOT, 'lib', 'transformers', 'ort-wasm-simd.wasm'),
  path.join(WIN_WWWROOT, 'js', 'speech.js'),
  path.join(WIN_WWWROOT, 'js', 'speech-worker.js'),
  path.join(WIN_WWWROOT, 'models', 'Xenova', 'whisper-tiny', 'config.json'),
  path.join(WIN_WWWROOT, 'models', 'Xenova', 'whisper-tiny', 'tokenizer.json'),
  path.join(WIN_WWWROOT, 'models', 'Xenova', 'whisper-tiny', 'onnx', 'encoder_model_quantized.onnx'),
  path.join(WIN_WWWROOT, 'models', 'Xenova', 'whisper-tiny', 'onnx', 'decoder_model_merged_quantized.onnx'),
  path.join(WIN_WWWROOT, 'js', 'voiceTyping.js'),
  path.join(WIN_WWWROOT, 'js', 'spellCheck.js'),
  path.join(WIN_WWWROOT, 'js', 'typeSuggest.js'),
  path.join(WIN_WWWROOT, 'spell', 'kn.txt'),
  path.join(WIN_WWWROOT, 'dictionary', 'index.html'),
  path.join(WIN_WWWROOT, 'dictionary', 'alar', 'index.json'),
  path.join(WIN_WWWROOT, 'scan', 'index.html'),
  path.join(WIN_WWWROOT, 'kannada-speech-to-text', 'index.html'),
  path.join(WIN_WWWROOT, 'lib', 'tesseract', 'tesseract.min.js'),
  path.join(WIN_WWWROOT, 'models', 'tesseract', 'kan.traineddata.gz'),
  path.join(WIN_WWWROOT, 'models', 'kannada-handwriting', 'model.json'),
  path.join(WIN_WWWROOT, 'fonts', 'SmartNudi1-Regular_0.ttf'),
  path.join(WIN_WWWROOT, 'fonts', 'Poppins-Regular.ttf')
];

let allPassed = true;
for (const file of essentialFiles) {
  if (!fs.existsSync(file)) {
    console.warn(`WARNING: Missing expected file: ${file}`);
    allPassed = false;
  }
}

if (allPassed) {
  console.log('\n[SUCCESS] Kannada Nudi Web packaged successfully with all offline assets & STT models!');
} else {
  console.error('\nERROR: Some expected files were not found.');
  process.exit(1);
}
