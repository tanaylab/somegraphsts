# Structs, enums and exports, as the reader of Julia sources sees them.
module Structs

export Plain, Parametric
export Mode, Steps

abstract type Parent end

"""
A plain struct.
"""
struct Plain
    x::Int
    untyped
end

@kwdef mutable struct Parametric{T} <: Parent
    """
    A documented field.
    """
    value::T = 1
    count::Int
    @atomic beats::Float64

    function Parametric(value, count)
        return new{typeof(value)}(value, count, 0.0)
    end

    Parametric(value) = Parametric(value, 0)
end

"""
A mode.
"""
@enum Mode fast slow

@enum Steps begin
    first
    second
end

end
