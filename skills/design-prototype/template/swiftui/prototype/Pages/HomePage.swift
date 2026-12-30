import SwiftUI

struct HomePage: View {
    var body: some View {
        List(Item.samples) { item in
            Text(item.name)
        }
        .navigationTitle("Home")
        .prototypePage("home")
    }
}
