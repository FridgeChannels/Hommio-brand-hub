import Foundation
import NaturalLanguage

// Input is whitelisted English catalog text or local normalized task/entities.
struct Output: Encodable {
    let revision: Int
    let dimensions: Int
    let os: String
    let vectors: [[Double]?]
}

guard let model = NLEmbedding.wordEmbedding(for: .english) else {
    throw NSError(domain: "Offline English vocabulary unavailable", code: 1)
}
let texts = try JSONDecoder().decode([String].self, from: FileHandle.standardInput.readDataToEndOfFile())
let vectors = texts.map { (text: String) -> [Double]? in
    guard text.allSatisfy({ $0.isASCII }) else { return nil }
    let words = text.lowercased().split { !$0.isASCII || !$0.isLetter }
    guard !words.isEmpty else { return nil }
    var sum = [Double](repeating: 0, count: model.dimension)
    for word in words {
        guard let vector = model.vector(for: String(word)) else { return nil }
        for i in sum.indices { sum[i] += vector[i] }
    }
    let norm = sqrt(sum.reduce(0) { $0 + $1 * $1 })
    guard norm.isFinite, norm > 0 else { return nil }
    return sum.map { $0 / norm }
}
let result = Output(revision: model.revision, dimensions: model.dimension,
                    os: ProcessInfo.processInfo.operatingSystemVersionString, vectors: vectors)
FileHandle.standardOutput.write(try JSONEncoder().encode(result))
