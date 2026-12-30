
#!/usr/bin/env python3
"""
Упаковывает текущий проект Telegraphff в архив telegraphff.zip
для быстрой загрузки на GitHub и автоматической сборки Android APK.
"""
import os
import zipfile

OUTPUT_ZIP = "telegraphff.zip"
EXCLUDE_DIRS = {
    "node_modules",
    "dist",
    ".git",
    "android",
    "ios",
    "__pycache__",
    ".vite",
}
EXCLUDE_FILES = {
    OUTPUT_ZIP,
    ".DS_Store",
    ".env",
    ".env.local",
    ".env.production",
    ".env.development",
    "local.properties",
}
EXCLUDE_EXTS = (".apk", ".aab", ".keystore", ".jks")


def make_zip(root_dir: str = ".") -> None:
    root_abs = os.path.abspath(root_dir)
    out_path = os.path.join(root_abs, OUTPUT_ZIP)
    count = 0

    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(root_abs):
            # Preserve .github directory explicitly, exclude heavy/generated dirs
            dirnames[:] = [d for d in dirnames if d not in EXCLUDE_DIRS]
            for filename in filenames:
                if filename in EXCLUDE_FILES or filename.endswith(EXCLUDE_EXTS):
                    continue
                full_path = os.path.join(dirpath, filename)
                rel_path = os.path.relpath(full_path, root_abs)
                zf.write(full_path, rel_path)
                count += 1

    print(f"Готово! Создан {OUTPUT_ZIP} ({count} файлов).")


if __name__ == "__main__":
    make_zip(".")
