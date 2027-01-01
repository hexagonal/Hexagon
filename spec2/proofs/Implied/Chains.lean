import Implied.Publish
/- The local helper, with the link solver and publication test.
   Names: 0 = c (the collection given to `found`), 1 = t (the type of `x`),
   2 = d (the collection taken by the local `has`). -/
namespace ConstraintStudy
namespace Chains
open Visible Shape Link Cases Publish

def d := hole 2

-- At `has`, the only link is Item(d) = t, and t already belongs to `found`.
-- Neither d alone nor d together with t publishes it as a definition of t there.
#guard !builds [2,1] [(d,t)]
-- Kept shared, the call `has(xs)` gives d = c. One link is left, and it is publishable.
#guard read [(d,c)] [(d,t)] == some ([c,t,c,v],[(c,t)])
#guard builds [0] [(c,t)]
-- Two uses at unrelated collections leave the equality that a forward projection cannot express.
#guard !builds [0,3] [(c,t),(v,t)]

/- Once links run between names, the test needs no order: no name is the answer
   of two links, and following links from the roots reaches them all. -/
theorem single {known : List Nat} {ls : Links} (ok : builds known ls) :
    ∀ i j, (hole i,hole j) ∈ ls → known.contains j = false := by
  induction ls generalizing known with
  | nil => simp
  | cons p ps ih =>
    rcases p with ⟨l,r⟩
    cases l <;> cases r <;> try contradiction
    rename_i a b
    simp only [builds, Bool.and_eq_true, Bool.not_eq_true'] at ok
    intro i j m
    rcases List.mem_cons.mp m with e | m
    · cases e; exact ok.1.2
    · have := ih ok.2 i j m
      simp at this ⊢; exact this.2

theorem once {known : List Nat} {a j : Nat} {ls : Links}
    (ok : builds known ((hole a,hole j)::ls)) : ∀ i, (hole i,hole j) ∉ ls := by
  intro i m
  simp only [builds, Bool.and_eq_true] at ok
  have := single ok.2 i j m
  simp at this
end Chains
end ConstraintStudy
