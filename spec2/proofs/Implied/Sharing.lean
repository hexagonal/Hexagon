import Implied.Publish
import Methods.Receivers
namespace ConstraintStudy
namespace Sharing
open CallStudy CallStudy.Waiting CallStudy.Receivers Visible Shape Cases Publish

-- Residual links between names after ordinary unification and coalescing.
-- Sharing crosses in both directions. Type determination only goes forward.
abbrev Edges := List (Nat × Nat)
def adj (es : Edges) : Deps := fun x =>
  es.flatMap fun (a,b) => (if x = a then [b] else []) ++ (if x = b then [a] else [])

theorem adjacent (es : Edges) (x y : Nat) :
    y ∈ adj es x ↔ (x,y) ∈ es ∨ (y,x) ∈ es := by
  simp only [adj,List.mem_flatMap,List.mem_append]
  constructor
  · rintro ⟨⟨i,j⟩,m,h⟩
    simp at h
    grind
  · rintro (m|m)
    · exact ⟨(x,y),m,.inl (by simp)⟩
    · exact ⟨(y,x),m,.inr (by simp)⟩

def keep (es : Edges) (vars seed : List Nat) (x : Nat) :=
  seed.any (fun y => reaches (adj es) vars y x)

theorem captures (es vars seed x) (m : x ∈ seed) : keep es vars seed x := by
  exact List.any_eq_true.mpr ⟨x,m,Receivers.refl ..⟩

theorem across {es : Edges} {vars seed : List Nat} {a b : Nat}
    (m : a ∈ vars) (e : b ∈ adj es a)
    (h : keep es vars seed a) : keep es vars seed b := by
  obtain ⟨s,u,p⟩ := List.any_eq_true.mp h
  exact List.any_eq_true.mpr ⟨s,u,compose _ _ _ _ _ m p (direct _ _ _ _ (by simp [reaches,e]))⟩

theorem indivisible {es : Edges} {vars : List Nat} (seed : List Nat) {a b : Nat}
    (m : a ∈ vars) (n : b ∈ vars) (e : (a,b) ∈ es) :
    keep es vars seed a ↔ keep es vars seed b := by
  exact ⟨across m ((adjacent ..).mpr (.inl e)), across n ((adjacent ..).mpr (.inr e))⟩

-- The least sharing forced by the no-crossing rule, leaving unrelated
-- variables eligible. No assumption that a known item identifies its owner.
theorem leastSharing (es : Edges) (vars seed : List Nat) (P : Nat → Prop)
    (start : ∀ x ∈ seed, P x) (closed : ∀ a b, (a,b) ∈ es → (P a ↔ P b))
    (x) (h : keep es vars seed x) : P x := by
  obtain ⟨s,m,p⟩ := List.any_eq_true.mp h
  have init := start s m
  clear h m
  induction vars generalizing s x with
  | nil =>
    simp [reaches,adjacent] at p
    rcases p with rfl|f|b
    · exact init
    · exact (closed _ _ f).mp init
    · exact (closed _ _ b).mpr init
  | cons i is ih =>
    simp only [reaches,Bool.or_eq_true,Bool.and_eq_true] at p
    rcases p with a|⟨a,b⟩
    · exact ih x s a init
    · exact ih x i b (ih i s a init)

-- Captured x is 1, local items 2, enclosing xs 0. Variable 3 is unrelated.
def localMask := keep [(2,1)] [0,1,2,3] [1]
#guard localMask 2 && !localMask 3
#guard keep [(2,1),(3,2)] [1,2,3] [1] 3
#guard !builds [2,1] [(u,t)]
#guard Cases.read [(u,c)] [(u,t)] == some ([c,t,c,v],[(c,t)])
#guard builds [0] [(c,t)]
#guard !builds [0,3] [(c,t),(v,t)]
#guard !keep [(2,1)] [0,1,2] [] 2
end Sharing
end ConstraintStudy
