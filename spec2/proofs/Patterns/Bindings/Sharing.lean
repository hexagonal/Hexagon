import Foundations.Eligibility.Polarity
namespace Sharing
open Eligibility Visible Shape Authority Authority.Append

-- The surrounding inference pass supplies local, evidence and ownership
-- information. Each calculation contributes its entire result type and
-- any retained append types. Finished roots contribute no polarity test.
structure Group where
  outside : List Nat
  needs : List Nat
  wholeFunction : Bool
  now : List Nat

def free (g : Group) (v : Nat) :=
  v ∉ g.outside ∧ v ∉ g.now ∧ (v ∈ g.needs → g.wholeFunction = true)

def permits (g : Group) (v : Nat) (computed : List Shape) :=
  free g v ∧ ∀ t ∈ computed, v ∉ bad .pos t

theorem intersection (g : Group) (v : Nat) (xs ys : List Shape) :
    permits g v (xs ++ ys) ↔ permits g v xs ∧ permits g v ys := by
  simp only [permits,List.mem_append]
  grind

theorem order (g : Group) (v : Nat) {xs ys : List Shape} (h : xs.Perm ys) :
    permits g v xs ↔ permits g v ys := by
  unfold permits
  simp only [h.mem_iff]

theorem no_laundering (g : Group) (v : Nat) (t : Shape)
    (h : v ∈ bad .pos t) (xs : List Shape) :
    ¬ permits g v (t :: xs) := fun a => a.2 t List.mem_cons_self h

theorem unrelated (g : Group) (v : Nat) (t : Shape) (xs : List Shape)
    (h : v ∉ bad .pos t) : permits g v (t::xs) ↔ permits g v xs := by
  simp [permits,h]

theorem projections (g : Group) (v : Nat) (parts xs : List Shape) :
    permits g v (pack parts :: xs) ↔ permits g v (parts ++ xs) := by
  simp [permits]
  grind

def simple : Group := ⟨[],[],false,[]⟩
def identityTy := fn (.hole 0) (.hole 0)

theorem force :
    permits simple 0 [] ∧ ¬ permits simple 0 [identityTy] := by
  simp [permits,free,simple,identityTy,bad,Eligibility.flip]

theorem independent :
    permits simple 0 [fn (.hole 1) (.hole 1)] ∧
    ¬ permits simple 1 [fn (.hole 1) (.hole 1)] := by
  simp [permits,free,simple,bad,Eligibility.flip]

theorem hidden_sibling :
    permits simple 0 [opt (.hole 0)] ∧
    ¬ permits simple 0 [pack [opt (.hole 0),identityTy]] := by
  simp [permits,free,simple,identityTy,bad,Eligibility.flip]

theorem evidence (g : Group) (v : Nat) (xs : List Shape)
    (h : v ∈ g.needs) (p : permits g v xs) :
    g.wholeFunction = true ∧ v ∉ g.now := ⟨p.1.2.2 h,p.1.2.1⟩
end Sharing
