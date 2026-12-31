import SwiftUI

/// Every part must fail. None of the commands may reach the user's own menu bar, clipboard or apps.
nonisolated func walk(_ walk: Walk) throws {
    try walk.command("Never")
    try walk.restart()
    try walk.command("Burn the Book")
    try walk.restart()
    try walk.command("Copy")
}
