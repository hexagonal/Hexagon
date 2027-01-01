import Constraints.Obligations
namespace ConstraintStudy
namespace Early
open CallStudy Inheritance Basis
def two : Public 2 := ⟨[(1,0)], 0, 1⟩    -- 0 Ring, 1 Frac with base Ring
def counts (i : Fin 2) : Bool := i == 0   -- the Frac comes from a debug block
theorem lost : (basis two [0,1]).filter counts = [] ∧
    basis two ([0,1].filter counts) = [0] := by decide
end Early
end ConstraintStudy
