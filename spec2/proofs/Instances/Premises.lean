/- Types can reduce while evidence does not.

   honor<c> Iterable<Nest(c)>                          type Item = Listing(Nest(Nest(c)))
   honor<c: Iterable, Item(c): Show> Show<Listing(c)>

   The equation has no projection in it at all, so it passes any test on
   projections. Every `Item(...)` reduces in one step. -/
namespace ConstraintStudy
namespace Premises

inductive Ty where
  | int
  | vec (c : Ty)
  | nest (c : Ty)
  | listing (c : Ty)
open Ty

def item : Ty → Option Ty
  | vec a => some a
  | nest c => some (listing (nest (nest c)))
  | _ => none

/- Finite evidence for `Show`. -/
inductive Shows : Ty → Prop where
  | int : Shows int
  | listing {c a} : item c = some a → Shows a → Shows (listing c)

theorem ordinary : Shows (listing (vec int)) := .listing rfl .int

theorem never {t : Ty} (h : Shows t) : ∀ c, t ≠ listing (nest c) := by
  induction h with
  | int => intro c e; cases e
  | listing eq _ ih =>
    intro c e
    cases e
    simp only [item, Option.some.injEq] at eq
    exact ih _ eq.symm

/- The goals never repeat either, so looking for a repeated goal finds nothing. -/
def size : Ty → Nat
  | int => 0
  | vec c | nest c | listing c => size c + 1

theorem grows (c a : Ty) (h : item (nest c) = some a) : size (listing (nest c)) < size a := by
  simp only [item, Option.some.injEq] at h
  subst h; simp [size]
end Premises
end ConstraintStudy
