import Matching.Lookup.Principal
namespace Cases
open Visible Shape Lookup OpenMatch

-- Owner 30 is Ordering, 31 is a different declaration, 40 is Option.
def orderT := atom 30
def opt (x : Shape) := app (atom 40) x
def only (id : Nat) (es : Equations) (n : Nat) : Option Equations :=
    if id = n then some es else none
def bare (x : Shape) : Lookup.Task := ⟨x, only 30 []⟩
def tag (t : Shape) := [(t,orderT)]

-- A program may have just one possible successful owner, yet no
-- authority to consult that owner's namespace.
theorem uniqueOwner (s : Sub) :
    models false [] [bare (hole 0)] s ↔ head (s 0) = some 30 := by
  simp [models,solves,met,readAt,bare,act,only]
  cases h : head (s 0) with
  | none => simp
  | some n => by_cases e : n = 30 <;> simp [e,Ne.symm,solves]

theorem unknown : ¬ passes [] [bare (hole 0)] := by
  rw [criterion]
  intro h
  have a : models true [] [bare (hole 0)] hole := by
    simp [models,solves,met,readAt,bare,act,head]
  have k := (uniqueOwner hole).mp (h.2 hole a)
  contradiction

theorem bothWays : passes (tag (hole 1)) [bare (hole 1)] ∧
    ¬ passes [(hole 1,atom 31)] [bare (hole 1)] := by
  rw [criterion,criterion]
  constructor
  · refine ⟨⟨fun _ => orderT,by simp [models,tag,solves,met,readAt,bare,orderT,act,head,only]⟩,?_⟩
    intro u h
    have e : u 1 = orderT := h.1.1
    simp [models,tag,solves,met,readAt,bare,act,e,orderT,head,only]
  · rintro ⟨⟨s,h⟩,_⟩
    have e : s 1 = atom 31 := h.1.1
    simp [models,met,readAt,bare,act,e,head,only] at h

-- Some(...) gives the Option spine. A qualified pattern in a different arm establishes
-- the payload owner. Option alone never establishes it.
def spine := [(hole 0,opt (hole 1))]
def nested := spine ++ tag (hole 1)
def aliases := [bare (hole 1),bare (hole 1)]
theorem beneath : ¬ passes spine aliases ∧ passes nested aliases := by
  rw [criterion,criterion]
  constructor
  · intro h
    let s : Sub := replace 0 (opt (hole 1))
    have a : models true spine aliases s := by
      simp [models,spine,aliases,solves,bare,met,readAt,s,replace,opt,act,head]
    have b := h.2 s a
    simp [models,aliases,bare,met,readAt,s,replace,act,head] at b
  · let u : Sub := fun n => if n = 0 then opt orderT else orderT
    refine ⟨⟨u,by simp [models,u,nested,spine,tag,opt,orderT,act,solves,aliases,
      met,readAt,bare,head,only]⟩,?_⟩
    intro v h
    have e : v 1 = orderT := h.1.2.1
    exact ⟨h.1,by simp [aliases,met,readAt,bare,act,e,orderT,head,only,solves]⟩

-- One known lookup can release another. The first job on the list
-- deliberately cannot run first.
def outer : Lookup.Task := ⟨hole 0, only 50 (tag (hole 1))⟩
def chain := [bare (hole 1),outer]
def ready := [(hole 0,atom 50)]
def verdict (ps : Equations) (ts : List Lookup.Task) :=
  match run ps ts with
  | .fail _ => false
  | .ok _ _ _ _ => true

#guard verdict ready chain
#guard verdict ready chain.reverse
#guard !verdict [] chain
#guard !verdict spine aliases
#guard verdict nested aliases
#guard !verdict [(hole 0,atom 31)] [bare (hole 0)]
#guard !verdict [(hole 0,atom 30)] [⟨hole 0,fun _ => none⟩]
#guard verdict [] []
#guard !verdict [(atom 51,opt (hole 2))] []
#guard verdict [(hole 0,opt (hole 2))] []

-- A rigid abstract parameter cannot silently become Option. A flexible
-- variable can be unified with it while the payload remains arbitrary.
theorem rigid : ¬ passes [(atom 51,opt (hole 2))] [] := by
  simp [noGate,solves,act,opt]

theorem flexible (x : Shape) :
    ∃ s, solves s [(hole 0,opt (hole 2))] ∧ s 2 = x := by
  exact ⟨fun i => if i = 0 then opt x else x,⟨rfl,trivial⟩,rfl⟩

-- A collision is a failed lookup. An explicitly named view has no
-- such lookup. Its view type has already supplied ordinary equations.
def imported : Lookup.Task := ⟨hole 0,fun n => if n = 51 then none else some []⟩
#guard !verdict [] [imported]
#guard !verdict [(hole 0,atom 51)] [imported]
#guard verdict [(hole 0,atom 52)] [imported]
#guard verdict [] []
end Cases
