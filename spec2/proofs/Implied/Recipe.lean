import Std
namespace ConstraintStudy
namespace Recipe

-- Families and constructor keys are declaration identities. Binary nodes
-- model two arguments. Use a dummy leaf for unary or constant forms.
inductive Ty where
  | v (i : Nat)
  | atom (tag : Nat)
  | node (tag : Nat) (l r : Ty)
  | ask (p : Nat) (owner : Ty)
  deriving DecidableEq, Repr, Inhabited
open Ty

inductive Form where
  | left | right | atom (n : Nat)
  | onLeft (p : Nat) | onRight (p : Nat)
  | make (tag : Nat) (a b : Form)
  deriving Repr
abbrev Table := Nat → Nat → Option Form
abbrev Env := Nat → Ty
def fill (l r : Ty) (a b : Env) : Form → Ty
  | .left => l
  | .right => r
  | .atom n => atom n
  | .onLeft p => a p
  | .onRight p => b p
  | .make k x y => node k (fill l r a b x) (fill l r a b y)

-- No recursive call on the freshly constructed result, or on a
-- projection result. Missing providers stay opaque for the equality
-- model. The evidence check must reject them separately.
def project (d : Table) (p : Nat) : Ty → Ty
  | node k l r =>
    match d p k with
    | none => ask p (node k l r)
    | some t => fill l r (fun q => project d q l) (fun q => project d q r) t
  | t => ask p t

def run (d : Table) (s : Env) : Ty → Ty
  | v i => s i
  | atom n => atom n
  | node k x y => node k (run d s x) (run d s y)
  | ask p x => project d p (run d s x)

theorem through (d : Table) (s : Env) (l r : Ty) (a b : Env) (t : Form) :
    run d s (fill l r a b t) =
      fill (run d s l) (run d s r) (run d s ∘ a) (run d s ∘ b) t := by
  induction t <;> simp_all [fill,run]

theorem commute (d : Table) (s : Env) (x : Ty) (p : Nat) :
    run d s (project d p x) = project d p (run d s x) := by
  induction x generalizing p with
  | v | atom | ask => rfl
  | node k l r il ir =>
    simp only [project,run]
    cases e : d p k with
    | none => simp [run,project,e]
    | some t =>
      simp only [through]
      have a : run d s ∘ (fun q => project d q l) = fun q => project d q (run d s l) := funext il
      have b : run d s ∘ (fun q => project d q r) = fun q => project d q (run d s r) := funext ir
      rw [a,b]

theorem compose (d : Table) (s t : Env) (x : Ty) :
    run d s (run d t x) = run d (run d s ∘ t) x := by
  induction x <;> simp_all [run,commute]

theorem norm (d : Table) (s : Env) (x : Ty) :
    run d s (run d v x) = run d s x := by
  rw [compose]; rfl

def vars : Ty → List Nat
  | v i => [i]
  | atom _ => []
  | node _ a b => vars a ++ vars b
  | ask _ x => vars x

theorem fillNames {l r : Ty} {a b : Env}
    (la : ∀ p, vars (a p) ⊆ vars l) (rb : ∀ p, vars (b p) ⊆ vars r) (t : Form) :
    vars (fill l r a b t) ⊆ vars l ++ vars r := by
  induction t with
  | onLeft p => exact List.Subset.trans (la p) (List.subset_append_left _ _)
  | onRight p => exact List.Subset.trans (rb p) (List.subset_append_right _ _)
  | make _ _ _ ih jh => exact List.append_subset.mpr ⟨ih,jh⟩
  | left => exact (List.subset_append_left _ _)
  | right => exact (List.subset_append_right _ _)
  | atom => simp [fill,vars]

theorem fewer (d : Table) (x : Ty) (p : Nat) :
    vars (project d p x) ⊆ vars x := by
  induction x generalizing p with
  | v | atom | ask => exact List.Subset.refl _
  | node k l r il ir =>
    simp only [project]
    cases e : d p k with
    | none => exact List.Subset.refl _
    | some t => exact fillNames (a:=fun q => project d q l) (b:=fun q => project d q r) il ir t
end Recipe
end ConstraintStudy
