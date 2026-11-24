"""
Structs, enums and exports, as the reader of Python sources sees them.
"""

from enum import Enum
from typing import ClassVar

__all__ = ["Mode", "Plain", "Point"]


class Mode(Enum):
    """
    A mode.
    """

    fast = 1
    slow = 2
    _hidden = 3


class Point:
    """
    A struct of annotations.
    """

    x: int
    y: float = 0
    _private: int
    LIMIT: ClassVar[int] = 3


class Plain:
    """
    A struct of the parameters of its constructor.
    """

    def __init__(self, x: int, y: str = "a", *, z=None) -> None:
        self.x = x
        self.y = y
        self._z = z

    @property
    def z(self) -> int | None:
        """
        A field typed by its property.
        """
        return self._z
