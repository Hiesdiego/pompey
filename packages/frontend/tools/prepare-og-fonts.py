"""Build the small, Satori-compatible Tickr Sans fonts from licensed Lato TTFs.

Requires fontTools. Pass a directory containing Lato-Regular.ttf and Lato-Bold.ttf.
The SIL OFL license in public/fonts must be retained with the generated files.
"""

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont


def main():
    source = Path(sys.argv[1])
    output = Path(__file__).resolve().parents[1] / "public" / "fonts"
    for weight in ("Regular", "Bold"):
        font = TTFont(source / f"Lato-{weight}.ttf")
        options = subset.Options()
        options.layout_features = ["kern"]
        options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=subset.parse_unicodes("U+0000-024F,U+2000-206F,U+20AC"))
        subsetter.subset(font)
        # Satori's OpenType parser rejects Lato's extension substitution lookup.
        if "GSUB" in font:
            del font["GSUB"]
        # Lato is a reserved font name under the OFL. Rename the derived subset.
        names = {
            1: "Tickr Sans", 2: weight, 3: f"Tickr Sans {weight}",
            4: f"Tickr Sans {weight}", 6: f"TickrSans-{weight}",
            16: "Tickr Sans", 17: weight,
        }
        for record in font["name"].names:
            if record.nameID in names:
                record.string = names[record.nameID]
        target = output / f"TickrSans-{weight}.ttf"
        font.save(target)
        print(f"Saved {target.name}: {target.stat().st_size} bytes")


if __name__ == "__main__":
    main()
