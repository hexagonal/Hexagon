import Tuples.Append.Arity
namespace Chain
open Visible Shape Authority Authority.Append AppendModel.Net Eligibility Cuts

-- let one = (t append True)
-- let two = (one append False)
-- 0 = t, 1 = one, 2 = the copy of one used inside two, 3 = two,
-- 4 and 5 = the copies used by the final pattern on two.
def flag := atom 10
def name := atom 11
def one : Job := ⟨hole 0,⟨flag,hole 1⟩⟩
def two : List Job := [⟨hole 0,⟨flag,hole 2⟩⟩,⟨hole 2,⟨flag,hole 3⟩⟩]
def last : List Job := [⟨hole 0,⟨flag,hole 4⟩⟩,⟨hole 4,⟨flag,hole 5⟩⟩]
def program := one :: (two ++ last)

-- The solver settles every append, from either end of the chain.
#guard solved [(hole 5,pack [name,flag,flag])] program
#guard solved [(hole 0,pack [name])] program
#guard !solved [] program
#guard !solved [(hole 5,pack [flag])] program

-- But at the binding of `two`, the input of its append is not a shared type,
-- so a test for "all the information it needs stays shared" refuses to wait.
def atTwo : Cut := ⟨[hole 0],true,hole 3,two,[]⟩
#guard atTwo.canWait [hole 0]
#guard !atTwo.canWait [hole 2]
#guard !atTwo.canWait [hole 3]

-- The two pending jobs at this binding inherit arity from the same
-- source even though neither intermediate result type is shared.
theorem rooted : ChainArity.Rooted atTwo (hole 3) := by
  apply ChainArity.Rooted.step (j := ⟨hole 2,⟨flag,hole 3⟩⟩) (by simp [atTwo,two])
  apply ChainArity.Rooted.step (j := ⟨hole 0,⟨flag,hole 2⟩⟩) (by simp [atTwo,two])
  apply ChainArity.Rooted.shared
  intro i m
  apply (ExportCheck.closure _ _).1
  apply List.mem_append_left
  exact List.mem_flatMap.mpr ⟨hole 0,by simp [atTwo,Cut.seeds,roots,protect],by simpa [support] using m⟩

theorem pattern {s : Sub} (ok : model [(hole 5,pack [hole 6,hole 7,hole 8])] program s) :
    s 0 = pack [s 6] ∧ s 7 = flag ∧ s 8 = flag := by
  have a := ok.2 ⟨hole 0,⟨flag,hole 4⟩⟩ (by simp [program,last])
  have b := ok.2 ⟨hole 4,⟨flag,hole 5⟩⟩ (by simp [program,last])
  obtain ⟨xs,h,f⟩ := a
  obtain ⟨ys,k,g⟩ := b
  have mid : ys = xs ++ [flag] := inject (k.symm.trans (f _ (List.mem_singleton_self _)))
  have endEq : s 5 = pack [s 6,s 7,s 8] := ok.1.1
  have eq : [s 6,s 7,s 8] = ys ++ [flag] := inject (endEq.symm.trans (g _ (List.mem_singleton_self _)))
  have e := congrArg List.dropLast eq
  simp at e
  rw [←e] at eq mid
  have hxs := congrArg List.dropLast mid
  simp at hxs
  rw [←hxs] at mid h
  simp at eq mid
  exact ⟨h,mid,eq⟩
end Chain
