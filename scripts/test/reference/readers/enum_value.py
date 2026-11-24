"""
An enum with a value which isn't a plain name.
"""

from enum import Enum

__all__ = ["Valued"]


class Valued(Enum):
    """
    Two values in one assignment.
    """

    first, second = 1, 2
