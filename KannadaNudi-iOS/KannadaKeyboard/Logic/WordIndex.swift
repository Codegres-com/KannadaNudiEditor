import Foundation

/// Prefix search over kannada_wordList.txt, best-known words first.
///
/// The file has one word per line, sorted by code point, with a usage score after a tab when
/// it is known ("ಮನೆ<TAB>62"); scripts/wordlist/build_wordlist.py writes it. The file is
/// memory-mapped and its bytes are searched directly, because iOS gives keyboards very little
/// memory. Keep in step with WordIndex.kt in the Android app.
final class WordIndex {
    private let data: Data

    private static let tab: UInt8 = 9
    private static let lf: UInt8 = 10
    private static let cr: UInt8 = 13

    private struct Match {
        let start: Int
        let end: Int
        let score: Int

        func beats(_ other: Match) -> Bool {
            return score > other.score || (score == other.score && end - start < other.end - other.start)
        }
    }

    init(contentsOf url: URL) throws {
        data = try Data(contentsOf: url, options: .mappedIfSafe)
    }

    /// Words starting with `prefix`: the word itself, then the most used, then the shortest.
    func search(_ prefix: String, limit: Int = 10) -> [String] {
        let key = Array(prefix.utf8)
        if key.isEmpty || limit <= 0 { return [] }

        return data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> [String] in
            var best = [Match]()
            var line = WordIndex.firstLine(atOrAfter: key, in: bytes)
            while line < bytes.count && WordIndex.compare(line, key, in: bytes) == 0 {
                var end = line
                while end < bytes.count && !WordIndex.isEnd(bytes[end]) { end += 1 }
                var next = end
                var score = 0
                while next < bytes.count && bytes[next] != WordIndex.lf {
                    let c = bytes[next]
                    if c >= 48 && c <= 57 { score = score * 10 + Int(c - 48) }
                    next += 1
                }
                let match = Match(start: line, end: end, score: end - line == key.count ? Int.max : score)
                WordIndex.add(match, to: &best, limit: limit)
                line = next + 1
            }
            return best.map { String(decoding: bytes[$0.start..<$0.end], as: UTF8.self) }
        }
    }

    // Keeps `best` sorted; words that tie stay in file (alphabetical) order.
    private static func add(_ match: Match, to best: inout [Match], limit: Int) {
        if best.count == limit, let last = best.last, !match.beats(last) { return }
        var i = best.count
        while i > 0 && match.beats(best[i - 1]) { i -= 1 }
        best.insert(match, at: i)
        if best.count > limit { best.removeLast() }
    }

    private static func firstLine(atOrAfter key: [UInt8], in bytes: UnsafeRawBufferPointer) -> Int {
        var lo = 0
        var hi = bytes.count
        while lo < hi {
            var start = (lo + hi) / 2
            while start > lo && bytes[start - 1] != lf { start -= 1 }
            if compare(start, key, in: bytes) < 0 {
                while start < bytes.count && bytes[start] != lf { start += 1 }
                lo = min(start + 1, bytes.count)
            } else {
                hi = start
            }
        }
        return lo
    }

    /// Order of the word at `line` against `key`; 0 when the word starts with it.
    private static func compare(_ line: Int, _ key: [UInt8], in bytes: UnsafeRawBufferPointer) -> Int {
        for i in 0..<key.count {
            if line + i >= bytes.count || isEnd(bytes[line + i]) { return -1 }
            let d = Int(bytes[line + i]) - Int(key[i])
            if d != 0 { return d }
        }
        return 0
    }

    private static func isEnd(_ b: UInt8) -> Bool {
        return b == tab || b == lf || b == cr
    }
}
