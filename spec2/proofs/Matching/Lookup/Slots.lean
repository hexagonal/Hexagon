import Matching.Lookup.Cases
namespace Slots
open Visible Shape Lookup OpenMatch Cases

-- The union Event is 60, Nat 61, String 62, Int 63.
-- Paid(n) is a bare name at subject 0, with n at 1. Its slot holds a Nat.
def event := atom 60
def paid : Lookup.Task := ⟨hole 0, only 60 [(hole 1,atom 61)]⟩
def known := [(hole 0,event)]

theorem slot (s : Sub) (h : models false known [paid] s) : s 1 = atom 61 := by
  have e : s 0 = event := h.1.1
  simpa [models,known,met,readAt,paid,act,e,event,head,only,solves] using h

-- 1. If a local function returning n generalised while Paid is unresolved, its uses
-- would hold copies of n (2 and 3). Copies are accepted at String and Int together.
-- The shared n is refused at String.
#guard verdict (known ++ [(hole 2,atom 62),(hole 3,atom 63)]) [paid]
#guard !verdict (known ++ [(hole 1,atom 62)]) [paid]
theorem unsound :
    (∃ s, models false (known ++ [(hole 2,atom 62)]) [paid] s) ∧
    ¬ ∃ s, models false (known ++ [(hole 1,atom 62)]) [paid] s := by
  constructor
  · refine ⟨fun i => if i = 0 then event else if i = 2 then atom 62 else atom 61, ?_⟩
    simp [models,known,event,met,readAt,paid,act,head,only,solves]
  · rintro ⟨s,h⟩
    have a := slot s ⟨⟨h.1.1,trivial⟩,h.2⟩
    have b : s 1 = atom 62 := h.1.2.1
    simp [a] at b

-- 2. signed(n) with signed : Int -> Int, read as an equation, refuses a legal program.
-- Left waiting, Paid settles n at Nat and the call can widen it.
#guard verdict known [paid]
#guard !verdict (known ++ [(hole 1,atom 63)]) [paid]

-- 3. A field selection is a task of the same kind. Item is at 0 with its order at 1,
-- the field order.status is at 2, and Open is looked up at 2.
def item : Lookup.Task := ⟨hole 0, only 70 [(hole 1,atom 71)]⟩
def field : Lookup.Task := ⟨hole 1, only 71 [(hole 2,atom 72)]⟩
def openCase : Lookup.Task := ⟨hole 2, only 72 []⟩
def line := [(hole 0,atom 70)]
#guard verdict line [openCase,field,item]
#guard verdict line [item,field,openCase]
#guard !verdict line [item,openCase]
end Slots
