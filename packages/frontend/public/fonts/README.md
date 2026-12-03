# Stock OG fonts

Tickr Sans is a Latin subset of Lato Regular and Bold, renamed to respect Lato's reserved font name. The unsupported OpenType substitution table is removed for compatibility with Satori. Keep `OFL-Lato.txt` with these fonts.

Source files: `https://raw.githubusercontent.com/google/fonts/main/ofl/lato/Lato-Regular.ttf` and `Lato-Bold.ttf` in the same directory. Source license: `OFL.txt` in that directory.

To rebuild, download both source TTFs into a temporary directory, install Python's `fonttools` package, and run:

```text
python packages/frontend/tools/prepare-og-fonts.py path/to/source-fonts
```

Re-render the fixture cards after rebuilding; font files that work in a browser can still contain tables unsupported by Satori.
