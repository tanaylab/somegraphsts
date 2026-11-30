# A top module which re-exports a name of a module, rather than the module.
module Partial

using Reexport

@reexport import .Other.name

end
