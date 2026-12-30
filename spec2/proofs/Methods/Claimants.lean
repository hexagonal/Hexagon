import Methods.Routes
namespace CallStudy
namespace Claimants
open Routes

-- The complete index for one spelling and head, already filtered for
-- public accessibility. A forward declaration claims a name but cannot
-- on that account be called. Routes to one member share its identity.
inductive Origin
  | field (id : Nat)
  | companion (id : Nat)
  | member (id : Nat)
  | widens (door member : Nat)

def canonical : Origin → Op
  | .field i => .field i
  | .companion i => .companion i
  | .member i | .widens _ i => .member i

def claim (xs : List Origin) := choose (xs.map canonical)

-- Reachability is checked on the selected operation. This predicate
-- represents only the declaration-order check, not instance search.
def resolve (xs : List Origin) (available : Op → Bool) :=
  (claim xs).filter available

theorem requiresUnique (xs available op) :
    resolve xs available = some op ↔
      (∃ o ∈ xs, canonical o = op) ∧
      (∀ o ∈ xs, canonical o = op) ∧ available op := by
  unfold resolve claim
  cases e : choose (xs.map canonical) with
  | none =>
    have h := (unique (xs.map canonical) op)
    rw [e] at h
    simp at h
    simp; grind
  | some a =>
    have h := (unique (xs.map canonical) op)
    rw [e] at h
    simp at h
    simp [Option.filter]; grind

theorem order (p : xs.Perm ys) (a) : resolve xs a = resolve ys a := by
  apply Option.ext
  intro x
  simp only [requiresUnique,p.mem_iff]

theorem oneOperation (xs : List Origin) (n door : Nat) (a) :
    resolve (.widens door n :: .member n :: xs) a = resolve (.member n :: xs) a := by
  unfold resolve claim
  rw [visibleSet ((Origin.widens door n :: .member n :: xs).map canonical)
    ((Origin.member n :: xs).map canonical) (by intro k; simp [canonical])]

theorem stillAmbiguous (xs : List Origin) (f c : Nat) (a) :
    resolve (.field f :: .companion c :: xs) a = none := by
  unfold resolve claim
  rw [collision _ (p := .field f) (q := .companion c)
    (by simp [canonical]) (by simp [canonical]) (by simp)]
  rfl

def above : Op → Bool | .companion _ => false | _ => true
#guard resolve [.field 1] above == some (.field 1)
#guard resolve [.field 1,.companion 2] above == none
#guard resolve [.companion 2] above == none
#guard resolve [.companion 2] (fun _ => true) == some (.companion 2)
#guard resolve [.widens 2 7,.member 7] above == some (.member 7)
#guard resolve [.member 7,.member 7] above == some (.member 7)
#guard resolve [.member 7,.widens 7 3] above == none
end Claimants
end CallStudy
