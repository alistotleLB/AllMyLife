# The photo optimizer's tools

`avifenc.exe` and `avifdec.exe` turn a JPEG into an AVIF file and back. AllMyLife starts them itself (`lib/optimizer.cjs`); they need no installation and never go online.

They come, unchanged, from the official Windows build of **libavif 1.4.2** (`windows-artifacts.zip`, https://github.com/AOMediaCodec/libavif/releases/tag/v1.4.2, SHA-256 `cb2d9fea43dcbab1d0707e3b37eb7b08070ad2fb60a2c188c39ec12382c0484a`). Its third tool, `avifgainmaputil.exe`, isn't needed and isn't here.

| File | Part of | Licence |
|---|---|---|
| `avifenc.exe`, `avifdec.exe` | libavif 1.4.2 | BSD 2-Clause, and what it lists for the parts it took over (`licenses/libavif.txt`) |
| (inside both) | aom 3.14.1, the AV1 encoder | BSD 2-Clause, with the Alliance for Open Media Patent License 1.0 (`licenses/aom.txt`) |
| (inside both) | dav1d 1.5.3, the AV1 decoder | BSD 2-Clause (`licenses/dav1d.txt`) |
| (inside both) | libyuv | BSD 3-Clause (`licenses/libyuv.txt`) |
| (inside both) | SharpYUV, a part of libwebp (AllMyLife doesn't use it) | BSD 3-Clause (`licenses/libwebp.txt`) |
| (inside both) | libjpeg-turbo 3.1.4.1 | IJG and BSD 3-Clause (`licenses/libjpeg-turbo.txt`) |
| (inside both) | libpng 1.6.58 | libpng licence (`licenses/libpng.txt`) |
| (inside both) | zlib 1.3.2 | zlib licence (`licenses/zlib.txt`) |
| `vcruntime140.dll` | Microsoft Visual C++ runtime 14.51.36247 | Microsoft's Visual C++ Redistributable terms: it may be shipped, unchanged, beside a program that needs it |

This software is based in part on the work of the Independent JPEG Group.

To change the version: replace the files, their licences and `files.json` (each file's SHA-256, checked by `npm test -- --only optimizer`), and measure again. A photo that was being imported while the tools changed is simply stored under another name.
