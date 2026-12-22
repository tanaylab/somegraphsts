class Tree:
    """
    TREE_DOC
    """

    __slots__ = ("linkage_matrix", "order", "linkage")

    linkage_matrix: npt.NDArray[np.float64]
    """
    The SciPy linkage matrix: a row per merge, with its two nodes, its height, and its number of leaves.
    """

    order: list[int]
    """
    The leaves, in the order of the dendrogram.
    """

    linkage: str
    """
    The name of the linkage method.
    """

    def __init__(self, *, linkage_matrix: npt.ArrayLike, order: Sequence[int], linkage: str) -> None:
        matrix = np.asarray(linkage_matrix, dtype=np.float64)
        leaves = _check_sequence(_check_index)(order, "Tree.order")
        if matrix.ndim != 2 or matrix.shape[1] != 4 or not _is_tree_size(matrix.shape[0], len(leaves)):
            raise ValueError(
                f"Tree: expected an (n - 1) x 4 linkage matrix and n leaves, got {matrix.shape} and {len(leaves)}"
            )
        self.linkage_matrix = matrix
        self.order = leaves
        self.linkage = _check_str(linkage, "Tree.linkage")

    @classmethod
    def from_scipy(cls, linkage_matrix: npt.ArrayLike, method: str) -> Tree:
        """
        A tree from a SciPy linkage matrix (e.g. from ``scipy.cluster.hierarchy.linkage``), and the name of its linkage
        method. The order of the leaves is the order of the dendrogram.
        """
        # Imported here, so only this method needs SciPy.
        from scipy.cluster import hierarchy  # type: ignore[import-untyped]  # pylint: disable=import-outside-toplevel

        matrix = np.asarray(linkage_matrix, dtype=np.float64)
        order = [int(leaf) for leaf in hierarchy.leaves_list(matrix)]
        return cls(linkage_matrix=matrix, order=order, linkage=method)

    def __eq__(self, other: object) -> bool:
        return (
            isinstance(other, Tree)
            and bool(np.array_equal(self.linkage_matrix, other.linkage_matrix))
            and self.order == other.order
            and self.linkage == other.linkage
        )

    __hash__ = None  # type: ignore[assignment]

    def __repr__(self) -> str:
        return f"Tree(linkage_matrix={self.linkage_matrix!r}, order={self.order!r}, linkage={self.linkage!r})"


# Whether a tree may have these numbers of merges and leaves. A tree without merges has at most one leaf.
def _is_tree_size(n_merges: int, n_leaves: int) -> bool:
    return n_leaves <= 1 if n_merges == 0 else n_leaves == n_merges + 1


# Fail unless a tree in SciPy's linkage layout is valid: each merge joins two earlier nodes which no other merge joins,
# its size is the number of leaves under it, and the order is the left-first order of the merges' leaves (SciPy's
# ``leaves_list``), so a permutation of the leaves.
def _check_tree(
    *,
    lefts: Sequence[int],
    rights: Sequence[int],
    heights: Sequence[float],
    sizes: Sequence[int],
    order: Sequence[int],
    path: str,
) -> None:
    n_merges = len(lefts)
    if len(rights) != n_merges or len(heights) != n_merges or len(sizes) != n_merges:
        raise _wire_error(path, "expected as many lefts, rights, heights and sizes")
    n_leaves = len(order)
    if not _is_tree_size(n_merges, n_leaves):
        raise _wire_error(path, "expected one more leaf in the order than merges")
    if sorted(order) != list(range(n_leaves)):
        raise _wire_error(f"{path}.order", "expected a permutation of the leaves")
    is_joined = [False] * (n_leaves + n_merges)
    for merge in range(n_merges):
        n_merged_leaves = 0
        for node in (lefts[merge], rights[merge]):
            if node < 0 or node >= n_leaves + merge or is_joined[node]:
                raise _wire_error(path, f"expected merge {merge} to join two earlier nodes which no other merge joins")
            is_joined[node] = True
            n_merged_leaves += 1 if node < n_leaves else sizes[node - n_leaves]
        if sizes[merge] != n_merged_leaves:
            raise _wire_error(
                f"{path}.sizes", f"expected the size of merge {merge} to be the number of leaves under it"
            )
    _check_left_first_order(lefts=lefts, rights=rights, sizes=sizes, order=order, path=path)


# Fail unless the order of a valid tree is the left-first order of the merges' leaves. Each merge's leaves take a range
# of positions, the root's (the last merge's) all of them. A merge's left node takes the start of its range, and its
# right node the rest. Each merge's nodes are its earlier nodes, so going down from the root visits each merge after
# its parent.
def _check_left_first_order(
    *,
    lefts: Sequence[int],
    rights: Sequence[int],
    sizes: Sequence[int],
    order: Sequence[int],
    path: str,
) -> None:
    n_leaves = len(order)
    starts = [0] * len(lefts)
    for merge in reversed(range(len(lefts))):
        start = starts[merge]
        for node in (lefts[merge], rights[merge]):
            if node >= n_leaves:
                starts[node - n_leaves] = start
                start += sizes[node - n_leaves]
            elif order[start] == node:
                start += 1
            else:
                raise _wire_error(
                    f"{path}.order",
                    f"expected the left-first order of the merges, with leaf {node} at position {start}",
                )


def _write_tree(value: Any, writer: _WireWriter, path: str) -> dict[str, Any]:
    if not isinstance(value, Tree):
        raise _type_error(path, "a Tree", value)
    matrix_path = f"{path}.linkage_matrix"
    matrix = np.asarray(value.linkage_matrix, dtype=np.float64)
    if matrix.ndim != 2 or matrix.shape[1] != 4:
        raise _wire_error(matrix_path, f"expected an (n - 1) x 4 matrix, got {matrix.shape}")
    counts = matrix[:, [0, 1, 3]]
    if not np.all(np.isfinite(counts)) or not np.array_equal(counts, np.round(counts)):
        raise _wire_error(matrix_path, "expected whole numbers of nodes and of leaves")
    heights = [
        _write_float(height, writer, _element_path(_element_path(matrix_path, merge), 2))
        for merge, height in enumerate(matrix[:, 2])
    ]
    lefts = [int(node) for node in matrix[:, 0]]
    rights = [int(node) for node in matrix[:, 1]]
    sizes = [int(size) for size in matrix[:, 3]]
    order = _check_sequence(_check_index)(value.order, f"{path}.order")
    _check_tree(lefts=lefts, rights=rights, heights=heights, sizes=sizes, order=order, path=path)
    return {
        "lefts": lefts,
        "rights": rights,
        "heights": heights,
        "sizes": sizes,
        "order": order,
        "linkage": _check_str(value.linkage, f"{path}.linkage"),
    }


def _read_tree(json: Any, reader: _WireReader, path: str) -> Tree:
    _read_object(json, path, ("lefts", "rights", "heights", "sizes", "order", "linkage"), None)
    lefts = _read_sequence(_read_int)(json["lefts"], reader, f"{path}.lefts")
    rights = _read_sequence(_read_int)(json["rights"], reader, f"{path}.rights")
    heights = _read_sequence(_read_float)(json["heights"], reader, f"{path}.heights")
    sizes = _read_sequence(_read_int)(json["sizes"], reader, f"{path}.sizes")
    order = _read_sequence(_read_index)(json["order"], reader, f"{path}.order")
    linkage = _read_str(json["linkage"], reader, f"{path}.linkage")
    _check_tree(lefts=lefts, rights=rights, heights=heights, sizes=sizes, order=order, path=path)
    matrix = np.column_stack((lefts, rights, heights, sizes)).astype(np.float64)
    return Tree(linkage_matrix=matrix, order=order, linkage=linkage)
