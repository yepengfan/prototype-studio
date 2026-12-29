import GardenKit
import SwiftUI

struct LogPage: View {
    let id: Plant.ID
    @Binding var path: [Page]
    @Environment(Garden.self) private var garden
    @State private var amount = ""
    @State private var fertilised = false
    @State private var failed = false

    var body: some View {
        Form {
            Section {
                TextField("Amount in ml", text: $amount)
                    .keyboardType(.numberPad)
                Toggle("Added fertiliser", isOn: $fertilised)
            } footer: {
                if failed {
                    Label("Enter how much water you gave.", systemImage: "exclamationmark.circle").foregroundStyle(.red)
                }
            }
            Section {
                Button("Save") {
                    guard let millilitres = Int(amount) else { return failed = true }
                    garden.water(id, amount: millilitres)
                    path.removeLast()
                }
                .buttonStyle(GardenButtonStyle())
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
        }
        .onChange(of: amount) { failed = false }
        .navigationTitle("Log watering")
        .prototypePage("log")
    }
}
