# A module which Tiny.jl doesn't re-export, so its exports aren't the package's.
module More

export Other

struct Other end

end
