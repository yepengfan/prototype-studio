import XCTest

/// Nothing there can be dragged.
@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("shelf")
    try walk.drag("Nothing stored", by: CGSize(width: 0, height: 60))
}
