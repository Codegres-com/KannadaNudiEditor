# Kannada word list: sources and licences

`kannada_wordList.txt`, used for suggestions in the Android and iOS keyboards, and
`KannadaNudiWeb/wwwroot/spell/kn.txt`, used by the web editor's spell checker and type suggestions, are built by
[build_wordlist.py](build_wordlist.py) from the sources below. Thank you to everyone who made
these words freely available.

| Source | What we use | Licence |
|---|---|---|
| [Alar](https://alar.ink) by V. Krishna ([data](https://github.com/alar-dict/data)) | Dictionary headwords | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| [Kannada Wikipedia](https://kn.wikipedia.org) contributors, through [wipfli/word-corpus](https://github.com/wipfli/word-corpus) | Words | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Kannada Wikipedia](https://kn.wikipedia.org) contributors, through the [HarfBuzz test texts](https://www.freedesktop.org/software/harfbuzz/testing/texts/wikipedia/) | Words and how often they are used | [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Wikidata](https://www.wikidata.org), through [wipfli/word-corpus](https://github.com/wipfli/word-corpus) | Names | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), through [wipfli/word-corpus](https://github.com/wipfli/word-corpus) | Place names | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| [Unicode Unilex](https://github.com/unicode-org/unilex), © Unicode, Inc. | Words and how often they are used | [Unicode License](https://github.com/unicode-org/unilex/blob/main/LICENSE) |
| [Kannada Hunspell dictionary](https://extensions.openoffice.org/en/projectrelease/kannada-dictionary-and-spellchecker-103) by Ramakrishna Reddy Yekulla | The project's earlier word list contains all of its words | GPL 2+ / LGPL 2.1+ / MPL 1.1+ |

**Changes made:** spelling and encoding errors were repaired, duplicates and non-words removed,
unreliable words left out, and a usage score added. The rules are in
[clean_wordlist.py](clean_wordlist.py) and [build_wordlist.py](build_wordlist.py).

The list, and the scripts that make it, are public in this repository, so anyone can reuse the
words under the licences of the sources they came from.
