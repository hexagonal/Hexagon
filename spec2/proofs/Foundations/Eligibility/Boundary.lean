import Foundations.Eligibility.Examples
namespace Eligibility.Boundary
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- Which substitutions agree on the stored roots is independent of the
-- order and multiplicity of equations and append occurrences.
theorem membership (i : Nat) (fixed : Types) (out : Shape) (ps : Equations) (js : List Job) :
    i ∈ support (roots fixed out ps js) ↔
      i ∈ support fixed ∨ i ∈ bad pos out ∨
      (∃ e ∈ ps, i ∈ bad pos e.1 ∨ i ∈ bad pos e.2) ∨
      (∃ j ∈ js, i ∈ bad pos j.src ∨ i ∈ bad pos j.use.payload ∨ i ∈ bad pos j.use.result) := by
  have aux (xs : List Nat) : ((xs.map hole).flatMap fv) = xs := by
    induction xs <;> simp_all [fv]
  unfold roots protect support
  rw [List.flatMap_append,aux]
  simp only [inspect,blocked,jobTerms,eqTerms,List.flatMap_cons,List.flatMap_append,List.flatMap_assoc]
  simp

theorem order (e : ∀ x, x ∈ ps ↔ x ∈ qs) (f : ∀ j, j ∈ js ↔ j ∈ ks)
    (s u : Sub) (fixed : Types) (out : Shape) :
    same (roots fixed out ps js) s u ↔ same (roots fixed out qs ks) s u := by
  simp only [rootsIff,membership,e,f]

-- Pointwise exactness for the policy as written. Any usage restriction
-- beyond the usual resolved test is visible as extra shared residual
-- variables. If none are extra, there is no conservative loss.
theorem noLoss (p : Principal (ps ++ more) js s) (b : model (ps ++ more) js base)
    (extra : support (Sharing.normal s (roots fixed out ps js)) ⊆ Uses.Required s fixed out)
    (safe : Uses.Required s fixed out ⊆ support (Sharing.normal s (roots fixed out ps js)))
    (us : ι → Sub) :
    Uses.ValidUses (ps ++ more) js (roots fixed out ps js) base us ↔
    Uses.InstancesAt s (Uses.Required s fixed out) base us := by
  rw [Uses.exactRoots p _ b]
  have h (i : Nat) : i ∈ support (Sharing.normal s (roots fixed out ps js)) ↔
      i ∈ Uses.Required s fixed out := ⟨fun x => extra x,fun x => safe x⟩
  simp only [Uses.InstancesAt,h]

-- The counterexample really has a free negative slot in its principal
-- solution. Pinning it is essential even for a covariant outer Option.
open Eligibility.Counterexample

def pre : Sub
  | 0 => pack []
  | 1 => endo (hole 2)
  | 3 => opt (endo (hole 2))
  | 4 => pack []
  | i => hole i

theorem principal : Principal late [job] pre := by
  constructor
  · refine ⟨⟨rfl,trivial⟩,?_⟩
    intro j m
    rw [List.mem_singleton.mp m]
    refine ⟨[],rfl,?_⟩
    intro v h
    rw [List.mem_singleton.mp h]
    rfl
  · intro s h i
    have z := h.1.1
    obtain ⟨xs,e,u⟩ := h.2 job (by simp)
    have a : xs = [] := inject (e.symm.trans z)
    subst xs
    have k := u job.use (by simp)
    simp [matchUse,job,twins,required,out,endo,opt,fn,pack,act] at k
    simp [cap,act,pack] at z
    unfold pre
    split <;> simp [act,endo,fn,opt,pack] <;> grind

theorem exactCost :
    Uses.Required pre [cap] out = [2] ∧
    support (Sharing.normal pre narrow) = [] ∧
    support (Sharing.normal pre wide) = [2] := by decide

theorem approved (b : model late [job] base) (us : ι → Sub) :
    Uses.ValidUses late [job] wide base us ↔
    Uses.InstancesAt pre (Uses.Required pre [cap] out) base us := by
  rw [Uses.exactRoots principal _ b,exactCost.1,exactCost.2.2]
end Eligibility.Boundary
