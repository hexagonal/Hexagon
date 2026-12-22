import Tuples.Append.Mixed
namespace ChainArity
open Visible Shape Authority Authority.Append AppendModel.Net Cuts

-- A finite derivation needs a shared starting point. A pending job
-- supplies an edge only from its whole source to its whole result.
inductive Rooted (c : Cut) : Shape → Prop where
  | shared {t} : c.waits [t] → Rooted c t
  | step {j : Job} : j ∈ c.pending → Rooted c j.src → Rooted c j.use.result

def sameLength (x y : Shape) := ∀ xs ys : Types,
  x = pack xs → y = pack ys → xs.length = ys.length

-- The premise compares two valid completions. This argument never
-- unifies their component types and never supplies a missing anchor.
theorem stable {c : Cut} {s u : Sub} {t : Shape} (path : Rooted c t)
    (shared : respects c s u)
    (left : ∀ j ∈ c.pending, holds s j)
    (right : ∀ j ∈ c.pending, holds u j) :
    sameLength (act s t) (act u t) := by
  induction path with
  | shared w =>
    intro xs ys a b
    exact congrArg List.length (inject (a.symm.trans ((uniform w shared _ (by simp)).trans b)))
  | @step j mem _ ih =>
    obtain ⟨xs,a,f⟩ := left j mem
    obtain ⟨ys,b,g⟩ := right j mem
    have e := ih xs ys a b
    intro vs ws v w
    have l := inject (v.symm.trans (f _ (List.mem_singleton_self _)))
    have r := inject (w.symm.trans (g _ (List.mem_singleton_self _)))
    simp [l,r,e]

-- Exact length agreement does not imply whole-type agreement.
theorem distinct (xs : Types) :
    Rooted Mixed.atTag (hole 1) ∧
    respects Mixed.atTag (Mixed.inst xs (atom 10)) (Mixed.inst xs (atom 11)) ∧
    holds (Mixed.inst xs (atom 10)) Mixed.tag ∧ holds (Mixed.inst xs (atom 11)) Mixed.tag ∧
    Mixed.inst xs (atom 10) 1 ≠ Mixed.inst xs (atom 11) 1 := by
  refine ⟨.step (j := Mixed.tag) (by simp [Mixed.atTag]) (.shared (computedDomain ..)),
    (Mixed.pins ..).mpr rfl,Mixed.valid ..,Mixed.valid ..,?_⟩
  intro e
  have p := inject e
  simp [Eligibility.opt] at p
end ChainArity
