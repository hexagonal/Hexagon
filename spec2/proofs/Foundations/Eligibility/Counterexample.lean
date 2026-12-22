import Foundations.Eligibility.General
namespace Eligibility.Counterexample
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- 0 captured t, 1 payload of twin(None), 2 parameter of the consumer's
-- endomorphism, 3 computed result, 4 unknown tail of the append result.
def cap := hole 0
def out := hole 3
def endo (x : Shape) := fn x x
def twins := pack [opt (hole 1),opt (hole 1)]
def required := pack [opt (endo (hole 2)),out]
def job : Job := ⟨cap,⟨twins,app required (hole 4)⟩⟩
def late : Equations := [(cap,pack [])]
def checkAt (t : Shape) : Equations := late ++ [(out,opt (endo t))]
def text := atom 21
def flag := atom 20

-- A weaker rule tests only the result of the binding and
-- the appended component; neither of those contains a negative slot.
def narrow := protect [cap] [out,twins]
def wide := roots [cap] out [] [job]
#guard narrow == [cap]
#guard wide == [cap,hole 2]
#guard !Net.solved [] [job]
#guard Net.solved late [job]
#guard Net.solved (checkAt flag) [job]
#guard Net.solved (checkAt text) [job]

def use (t : Shape) : Sub
  | 0 => pack []
  | 1 => endo t
  | 2 => t
  | 3 => opt (endo t)
  | _ => pack []

theorem fits (t : Shape) : model late [job] (use t) := by
  refine ⟨⟨rfl,trivial⟩,?_⟩
  intro j m
  rw [List.mem_singleton.mp m]
  refine ⟨[],rfl,?_⟩
  intro u h
  rw [List.mem_singleton.mp h]
  rfl

-- The exact-length solution contains a negative slot in the result.
theorem forced (h : model late [job] s) : act s out = opt (endo (s 2)) := by
  have h0 := h.1.1
  obtain ⟨xs,e,u⟩ := h.2 job (by simp)
  have eq : xs = [] := inject (e.symm.trans h0)
  subst xs
  have k := u job.use (by simp)
  simp [matchUse,job,twins,required,cap,out,endo,opt,fn,pack,act] at k ⊢
  grind

theorem both :
    ∃ s u, model late [job] s ∧ model late [job] u ∧ same narrow s u ∧
      act s out = opt (endo flag) ∧ act u out = opt (endo text) := by
  exact ⟨_,_,fits flag,fits text,by simp [same,Sharing.agreeOn,narrow,protect,blocked,
    twins,cap,out,use,act,bad,pack,edge,down,opt],rfl,rfl⟩

theorem corrected (a : model late [job] s) (b : model late [job] u)
    (e : same wide s u) : act s out = act u out := by
  have eq : s 2 = u 2 := e (hole 2) (by decide)
  rw [forced a,forced b,eq]

theorem negative (x : Nat) : bad pos (opt (endo (hole x))) = [x] := by
  simp [endo,bad,flip]

-- The two late instantiations are incompatible at the corrected roots.
theorem rejected :
    ¬ ∃ s u, model late [job] s ∧ model late [job] u ∧ same wide s u ∧
        act s out = opt (endo flag) ∧ act u out = opt (endo text) := by
  rintro ⟨s,u,a,b,e,r,t⟩
  have ne : opt (endo flag) ≠ opt (endo text) := by decide
  exact ne (r.symm.trans ((corrected a b e).trans t))
end Eligibility.Counterexample
