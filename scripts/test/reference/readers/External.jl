# A top module which re-exports a package, rather than a module of the files.
module External

using Reexport

@reexport using Reexport

end
