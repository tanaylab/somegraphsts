# A stub of the types which somegraphspy writes for the results of drawing a graph, which the module of the real schema
# imports only for type checking. The tests of the module have no somegraphspy, so mypy reads this instead.

from typing import Any

from somegraphs_schema import DrawingFormat
from somegraphs_schema import GraphSizes

class GraphFigure:
    figure: Any
    sizes: GraphSizes
    graph_kind: str

class Drawing:
    format: DrawingFormat
    content: bytes | str
    sizes: GraphSizes | None
    graph_kind: str
