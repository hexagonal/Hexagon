import Implied.Tests
import Calls.Inheritance
import Methods.Claimants
namespace ConstraintStudy
namespace Views
open Visible Shape Link Out Cases CallStudy CallStudy.Claimants CallStudy.Routes

-- One stored vector and one additional scalar source. The source of a
-- membership check must be admitted at the chosen ELEMENT parameter.
def direct {n} (p : Inheritance.Public n) (cs : Inheritance.Face n)
    (src x dst : Nat) :=
  Friendly.view true src dst ∧ Friendly.view false x dst ∧
    Inheritance.arithmetic p cs dst
def scalar (k : Nat) := atom (10+k)
def generic {n} (p : Inheritance.Public n) (cs : Inheritance.Face n)
    (src x dst : Nat) :=
  Friendly.view true src dst ∧ ∃ i,
    item (vec (scalar dst)) = found (scalar i) ∧
    Friendly.view false x i ∧ Inheritance.arithmetic p cs i

theorem same {n} (p : Inheritance.Public n) (cs : Inheritance.Face n)
    (src x dst : Nat) : generic p cs src x dst ↔ direct p cs src x dst := by
  unfold generic direct
  have h (i : Nat) : item (vec (scalar dst)) = found (scalar i) ↔ dst = i := by
    simp [item,vec,scalar]
  simp only [h]
  grind

def book : Inheritance.Public 2 := ⟨[(1,0)],0,1⟩
-- 0 = Nat, 1 = Int, 2 = Dec, 3 = Rat.
theorem membership (n : Nat) (b : n ≤ 3) :
    generic book [] 0 3 n ↔ n = 3 := by
  rw [same]
  simp [direct,Friendly.view,←Inheritance.exactRank,show Inheritance.rank book [] = 0 from rfl]
  omega

theorem noStoredDec (n : Nat) (b : n ≤ 3) : ¬ generic book [] 2 3 n := by
  rw [same]
  simp [direct,Friendly.view]; omega

theorem fraction (n : Nat) (b : n ≤ 3) :
    generic book [1] 0 0 n ↔ n = 3 := by
  rw [same]
  simp [direct,Friendly.view,←Inheritance.exactRank,
    show Inheritance.rank book [1] = 3 from by decide]
  omega

-- Range has fixed Nat items. A separate scalar conversion after
-- extraction remains legal. Labelled is not a storage-view wrapper.
theorem fixed :
    item (atom 4) = found (atom 5) ∧
    ¬ Inheritance.arithmetic book [1] 0 ∧ Friendly.view false 0 3 := by
  rw [←Inheritance.exactRank]; decide

theorem noWrapperView :
    item (label (vec (scalar 0))) = found (scalar 0) ∧
    Friendly.view true 0 3 ∧
    label (vec (scalar 0)) ≠ label (vec (scalar 3)) := by decide

-- Resolve once on the definition's written interface. A later companion
-- lookup can disagree, so never repeat it on instantiation.
def openBound := [Origin.member 8]
def concrete := [Origin.companion 2,Origin.member 8]
theorem noRelookup :
    resolve openBound (fun _ => true) = some (.member 8) ∧
    resolve concrete (fun _ => true) = none ∧
    resolve [.member 8,.member 8] (fun _ => true) = some (.member 8) ∧
    resolve [.member 8,.member 9] (fun _ => true) = none := by decide
end Views
end ConstraintStudy
