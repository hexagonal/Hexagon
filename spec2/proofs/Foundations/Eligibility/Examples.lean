import Foundations.Eligibility.Anchors
import Foundations.Eligibility.Counterexample
namespace Eligibility.Tests
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign
open Eligibility.Counterexample

-- The projection and tuple components on the
-- result side have only positive slots. The two tests agree.
def capture := [cap]
def mixed : Job :=
  ⟨cap,⟨pack [endo (hole 1),opt (hole 6)],
    app (app (hole 7) (app out (hole 8))) (hole 4)⟩⟩
def mixedRoots := roots capture out [] [mixed]
def fill (t : Shape) : Sub
  | 0 => pack []
  | 1 => flag
  | 3 => opt t
  | 6 => t
  | 7 => endo flag
  | _ => pack []

#guard mixedRoots == [cap,hole 1]
#guard Uses.narrow capture out [mixed] == mixedRoots
#guard Net.solved late [mixed]
#guard !Net.solved [] [mixed]

theorem mixedFits (t : Shape) : model late [mixed] (fill t) := by
  refine ⟨⟨rfl,trivial⟩,?_⟩
  intro j m
  rw [List.mem_singleton.mp m]
  refine ⟨[],rfl,?_⟩
  intro v u
  rw [List.mem_singleton.mp u]
  rfl

theorem bothUses : ∃ s u, model late [mixed] s ∧ model late [mixed] u ∧
    same mixedRoots s u ∧ act s out = opt flag ∧ act u out = opt text := by
  refine ⟨_,_,mixedFits flag,mixedFits text,?_,rfl,rfl⟩
  rw [show mixedRoots = [cap,hole 1] from by decide]
  simp [same,Sharing.agreeOn,cap,act,fill]

def identityJob : Job := ⟨cap,⟨endo (hole 1),app out (hole 4)⟩⟩
def idRoots := roots capture out [] [identityJob]
#guard idRoots == [cap,hole 1]
#guard Net.solved late [identityJob]

theorem identityType (h : model late [identityJob] s) : act s out = endo (s 1) := by
  obtain ⟨xs,e,u⟩ := h.2 identityJob (by simp)
  have a : xs = [] := inject (e.symm.trans h.1.1)
  subst xs
  have k := u identityJob.use (by simp)
  simpa [matchUse,identityJob,endo,fn,pack,act,out] using (Shape.app.inj k).1

theorem stillShared (a : model late [identityJob] s) (b : model late [identityJob] u)
    (agree : same idRoots s u) : act s out = act u out := by
  have k : s 1 = u 1 := agree (hole 1) (by decide)
  rw [identityType a,identityType b,k]

-- Arrays of independent labels are unnecessary here. Repeated occurrences
-- share by variable identity. One bad occurrence suffices in any sibling.
#guard bad pos (pack [opt (hole 1),fn (hole 1) (hole 2)]) == [1]
#guard bad pos (fn (fn (hole 1) (atom 7)) (hole 2)) == []
#guard bad pos (fn (fn (hole 1) (hole 2)) (hole 3)) == [2]
#guard bad pos (opt (invariant (opt (hole 1)))) == [1]
#guard bad pos (fn (invariant (hole 1)) (hole 2)) == [1]
#guard bad pos (pack [opt (hole 1),opt (hole 2)]) == []
#guard roots [cap,hole 6] out [] [mixed] == [cap,hole 6,hole 1]
#guard 6 ∈ support (roots [cap,opt (hole 6)] out [] [mixed])
#guard 6 ∉ support mixedRoots

-- A genuine conservative loss. Expected (Option(a -> a), Option(a)),
-- supplied (None,None) with INDEPENDENT payloads. Only the second value
-- escapes. If the length is already known, Option(a) is covariant.
def independent : Job := ⟨cap,⟨pack [opt (hole 1),opt (hole 6)],
  app (pack [opt (endo (hole 2)),opt (hole 2)]) (hole 4)⟩⟩
def value := opt (hole 2)
def restricted := roots capture value [] [independent]
def instanceAt (t : Shape) : Sub
  | 0 => pack []
  | 1 => endo t
  | 2 | 6 => t
  | _ => pack []

#guard restricted == [cap,hole 2]
#guard Uses.narrow capture value [independent] == [cap]
#guard Net.solved late [independent]
#guard bad pos value == []

theorem possible (t : Shape) : model late [independent] (instanceAt t) := by
  refine ⟨⟨rfl,trivial⟩,?_⟩
  intro j m
  rw [List.mem_singleton.mp m]
  refine ⟨[],rfl,?_⟩
  intro v u
  rw [List.mem_singleton.mp u]
  rfl

-- Explicit principal solution when length is known, showing that the
-- result variable is open and no part of the capture determines it.
def pre : Sub
  | 0 => pack []
  | 1 => endo (hole 2)
  | 4 => pack []
  | 6 => hole 2
  | i => hole i

theorem prePrincipal : Principal late [independent] pre := by
  constructor
  · refine ⟨⟨rfl,trivial⟩,?_⟩
    intro j m
    rw [List.mem_singleton.mp m]
    refine ⟨[],rfl,?_⟩
    intro v u
    rw [List.mem_singleton.mp u]
    rfl
  · intro s h i
    have z := h.1.1
    obtain ⟨xs,e,u⟩ := h.2 independent (by simp)
    have a : xs = [] := inject (e.symm.trans z)
    subst xs
    have k := u independent.use (by simp)
    simp [matchUse,independent,endo,opt,fn,pack,act] at k
    simp [cap,act,pack] at z
    unfold pre
    split <;> simp [act,endo,fn,pack] <;> grind

theorem overrestricts :
    (∃ s u, model late [independent] s ∧ model late [independent] u ∧
      same capture s u ∧ act s value ≠ act u value) ∧
    (∀ s u, same restricted s u → act s value = act u value) ∧
    Uses.Required pre capture value = [] := by
  refine ⟨⟨_,_,possible flag,possible text,?_,by decide⟩,?_,rfl⟩
  · simp [same,Sharing.agreeOn,capture,cap,act,instanceAt]
  · intro s u e
    have k : s 2 = u 2 := e (hole 2) (by decide)
    simp [value,opt,act,k]
end Eligibility.Tests
