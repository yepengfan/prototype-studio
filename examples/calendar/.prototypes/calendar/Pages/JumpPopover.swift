import SwiftUI

struct JumpPopover: View {
    @Environment(\.dismiss) private var dismiss
    @State private var date = DateComponents(calendar: .init(identifier: .gregorian), year: 2026, month: 10, day: 14).date ?? .distantPast

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Go to date").font(.headline)
            DatePicker("Date", selection: $date, displayedComponents: .date).datePickerStyle(.graphical).labelsHidden()
            Button("Today") { dismiss() }
        }
        .padding(16)
    }
}
