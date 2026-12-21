import Foundation

class DictionaryLoader {
    private var index: WordIndex?
    private let queue = DispatchQueue(label: "com.kannadanudi.dictionary", qos: .userInitiated)

    func loadDictionary() {
        queue.async {
            self.load()
        }
    }

    private func load() {
        guard let url = Bundle.main.url(forResource: "kannada_wordList", withExtension: "txt") else {
            print("Dictionary file not found")
            return
        }

        do {
            index = try WordIndex(contentsOf: url)
        } catch {
            print("Error loading dictionary: \(error)")
        }
    }

    func getSuggestions(_ prefix: String) -> [String] {
        return queue.sync {
            index?.search(prefix) ?? []
        }
    }
}
