import Constraints.Basis
namespace ConstraintStudy
namespace Bundles
open CallStudy Inheritance Basis
variable {m : Nat} (p : Public m)

-- Any inspection of the *declared* closure: member identifiers for
-- dot lookup, inherited members that block Unit, and arithmetic predicates.
def sees (s : Face m) (owner : Fin m → Prop) :=
  ∃ i, has p s i ∧ owner i

theorem inspect {s t : Face m} (h : same p s t) (owner : Fin m → Prop) :
    sees p s owner ↔ sees p t owner := by
  have atRoot (i : Fin m) : has p s i ↔ has p t i := by
    rw [exactHas,exactHas]
    exact ⟨fun a P c r => a P c ((h P c).mpr r),fun a P c r => a P c ((h P c).mp r)⟩
  simp only [sees,atRoot]

def defaultOK (s : Face m) (bad unit : Fin m → Prop) :=
  ¬sees p s bad ∧ contains s unit

theorem localCheck {s t : Face m} (h : same p s t) (bad unit : Fin m → Prop)
    (u : closed p unit) : defaultOK p s bad unit ↔ defaultOK p t bad unit := by
  rw [defaultOK,defaultOK,inspect p h,h unit u]

end Bundles
end ConstraintStudy
