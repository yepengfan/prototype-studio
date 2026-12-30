import SwiftUI

/// Tomorrow's rain, loaded from the weather service.
public struct WeatherCard: View {
    @State private var forecast = "Loading"

    public init() {}

    public var body: some View {
        LabeledContent("Rain tomorrow", value: forecast)
            .task {
                guard let url = URL(string: "https://weather.example/tomorrow"), let (data, _) = try? await URLSession.shared.data(from: url) else { return }
                forecast = String(decoding: data, as: UTF8.self)
            }
    }
}
